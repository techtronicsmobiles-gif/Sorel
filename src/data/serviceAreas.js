// Initial operational pickup coverage in southern Tamil Nadu.
// In production, these records are managed in PostgreSQL (districts, cities, pincodes)
// and hydrated via GET /api/locations/serviceable.
export const serviceAreas = [
  {
    district: 'Kanyakumari',
    city: 'Nagercoil',
    pincodes: ['629001', '629002', '629003', '629004', '629165', '629702', '629251'],
  },
  {
    district: 'Tirunelveli',
    city: 'Tirunelveli',
    pincodes: ['627001', '627002', '627006', '627007', '627401', '627117'],
  },
  {
    district: 'Thoothukudi',
    city: 'Thoothukudi',
    pincodes: ['628001', '628002', '628003', '628008', '628501', '628215', '628601'],
  },
  {
    district: 'Tenkasi',
    city: 'Tenkasi',
    pincodes: ['627811', '627802', '627756', '627751'],
  },
]
