import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'

function readRepoFile(rel) {
  return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
}

/**
 * Extracts active SELECT RLS policies from SQL migration files in order
 * (honoring DROP POLICY IF EXISTS) and returns Map<table, Map<policyName, body>>.
 */
function buildEffectiveSelectPolicies(migrationFiles) {
  const tables = new Map()

  for (const file of migrationFiles) {
    const sql = readRepoFile(file)

    // Strip SQL line comments for clean parsing
    const cleaned = sql.replace(/--[^\n]*/g, '')

    // Process DROP POLICY and CREATE POLICY in order of appearance
    const stmtRegex =
      /(DROP\s+POLICY\s+IF\s+EXISTS\s+"([^"]+)"\s+ON\s+(?:public\.)?(\w+)\s*;|CREATE\s+POLICY\s+"([^"]+)"\s+ON\s+(?:public\.)?(\w+)\s+FOR\s+(SELECT|ALL)[\s\S]*?;)/gi

    let match
    while ((match = stmtRegex.exec(cleaned)) !== null) {
      if (match[2] && match[3]) {
        const policyName = match[2]
        const table = match[3].toLowerCase()
        tables.get(table)?.delete(policyName)
      } else if (match[4] && match[5]) {
        const policyName = match[4]
        const table = match[5].toLowerCase()
        const body = match[1]
        if (!tables.has(table)) tables.set(table, new Map())
        tables.get(table).set(policyName, body)
      }
    }
  }
  return tables
}

/**
 * Extracts direct table references inside RLS policy bodies (FROM <tbl> / JOIN <tbl>).
 * SECURITY DEFINER helper functions break policy expansion cycles by design.
 */
function buildPolicyDependencyGraph(policyMap) {
  const graph = new Map()
  for (const [table, policies] of policyMap.entries()) {
    const deps = new Set()
    for (const body of policies.values()) {
      const refRegex = /\b(?:FROM|JOIN)\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi
      let m
      while ((m = refRegex.exec(body)) !== null) {
        const target = m[1].toLowerCase()
        if (policyMap.has(target)) deps.add(target)
      }
    }
    graph.set(table, deps)
  }
  return graph
}

function findCycles(graph) {
  const visited = new Set()
  const stack = new Set()
  const cycles = []

  function dfs(node, trail) {
    visited.add(node)
    stack.add(node)
    for (const next of graph.get(node) || []) {
      if (stack.has(next)) {
        cycles.push([...trail.slice(trail.indexOf(next)), next])
      } else if (!visited.has(next)) {
        dfs(next, [...trail, next])
      }
    }
    stack.delete(node)
  }

  for (const node of graph.keys()) {
    if (!visited.has(node)) dfs(node, [node])
  }
  return cycles
}

describe('RLS 42P17 Recursion Investigation & Migration 0009 Verification', () => {
  it('confirms the exact orders <-> pickup_assignments cycle exists in 0002 before 0009', () => {
    const beforePolicies = buildEffectiveSelectPolicies([
      'supabase/migrations/0002_rls_and_rbac.sql',
      'supabase/migrations/0005_simple_offers_and_lifecycle.sql',
    ])
    const graphBefore = buildPolicyDependencyGraph(beforePolicies)
    const cyclesBefore = findCycles(graphBefore)
    expect(cyclesBefore.length).toBeGreaterThan(0)
    const flat = cyclesBefore.map((c) => c.join(' -> ')).join(' | ')
    expect(flat).toMatch(/orders.*pickup_assignments|pickup_assignments.*orders/)
  })

  it('proves migration 0009 eliminates ALL RLS policy recursion cycles across all tables', () => {
    const afterPolicies = buildEffectiveSelectPolicies([
      'supabase/migrations/0002_rls_and_rbac.sql',
      'supabase/migrations/0005_simple_offers_and_lifecycle.sql',
      'supabase/migrations/0007_series_catalogue_and_booking_sync.sql',
      'supabase/migrations/0009_fix_orders_pickups_rls_recursion.sql',
    ])
    const graphAfter = buildPolicyDependencyGraph(afterPolicies)
    const cyclesAfter = findCycles(graphAfter)
    expect(cyclesAfter).toEqual([])
  })

  it('hardens every SECURITY DEFINER function in 0009 with pinned search_path, auth.uid() guard, and restricted EXECUTE grants', () => {
    const m9 = readRepoFile('supabase/migrations/0009_fix_orders_pickups_rls_recursion.sql').replace(/--[^\n]*/g, '')

    for (const fn of ['is_order_owner', 'is_assigned_pickup_agent', 'is_assigned_inspector']) {
      expect(m9).toContain(`CREATE OR REPLACE FUNCTION public.${fn}(p_order_id UUID)`)
      expect(m9).toContain(`REVOKE ALL ON FUNCTION public.${fn}(UUID) FROM PUBLIC, anon;`)
      expect(m9).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}(UUID) TO authenticated, service_role;`)
    }
    const definerCount = (m9.match(/SECURITY DEFINER/g) || []).length
    const safeSearchPathCount = (m9.match(/SET search_path = public, pg_temp/g) || []).length
    expect(definerCount).toBe(3)
    expect(safeSearchPathCount).toBeGreaterThanOrEqual(3)
    expect((m9.match(/auth\.uid\(\) IS NOT NULL/g) || []).length).toBeGreaterThanOrEqual(3)
  })

  it('keeps migrations 0007, 0008, and 0009 strictly forward-only and non-destructive', () => {
    for (const file of [
      'supabase/migrations/0007_series_catalogue_and_booking_sync.sql',
      'supabase/migrations/0008_production_hardening_rpcs_and_rate_limits.sql',
      'supabase/migrations/0009_fix_orders_pickups_rls_recursion.sql',
    ]) {
      const sql = readRepoFile(file)
      expect(sql, `${file} must not DROP TABLE`).not.toMatch(/\bDROP\s+TABLE\b/i)
      expect(sql, `${file} must not TRUNCATE`).not.toMatch(/\bTRUNCATE\b/i)
      expect(sql, `${file} must not DELETE rows`).not.toMatch(/\bDELETE\s+FROM\b/i)
    }
  })

  it('includes a complete transactional staging RLS verification script wrapped in BEGIN ... ROLLBACK', () => {
    const verifySql = readRepoFile('supabase/tests/verify_rls_and_migrations.sql')
    expect(verifySql.trim().startsWith('--')).toBe(true)
    expect(verifySql).toContain('BEGIN;')
    expect(verifySql.trim().endsWith('ROLLBACK;')).toBe(true)
    expect(verifySql).toContain('SET LOCAL ROLE anon;')
    expect(verifySql).toContain('SET LOCAL ROLE authenticated;')
    expect(verifySql).toContain('42P17')
    expect(verifySql).toContain('Test Customer A')
    expect(verifySql).toContain('Test Customer B')
    expect(verifySql).toContain('Test City Manager KK')
    expect(verifySql).toContain('Test Pickup Agent')
    expect(verifySql).toContain('Test Inspector')
  })
})
