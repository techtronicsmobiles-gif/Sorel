import { lazy } from 'react'
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom'
import Layout from './components/Layout'
import Boundary from './components/Boundary'
import { EmptyState } from './components/UI'
import Home from './pages/Home'
import './App.css'
const Sell = lazy(() => import('./pages/Sell'))
const Orders = lazy(() => import('./pages/Orders'))
const Account = lazy(() => import('./pages/Account'))
const Admin = lazy(() => import('./pages/Admin'))
const Contact = lazy(() => import('./pages/Contact'))
const ImageCredits = lazy(() => import('./pages/ImageCredits'))
export default function App() {
  return (
    <Boundary>
      <BrowserRouter>

          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Home />} />
              <Route
                path="sell/:brandId?/:modelId?/:step?"
                element={<Sell />}
              />
              <Route path="track" element={<Orders />} />
              <Route path="booking/:id" element={<Orders confirmation />} />
              <Route path="login" element={<Account login />} />
              <Route path="account/:tab?" element={<Account />} />
              <Route path="image-credits" element={<ImageCredits />} />
              <Route path="admin" element={<Admin />} />
              <Route path="contact" element={<Contact />} />
              <Route
                path="*"
                element={
                  <EmptyState
                    title="Page not found"
                    action={
                      <Link className="button" to="/">
                        Return home
                      </Link>
                    }
                  >
                    Check the address or return to the homepage.
                  </EmptyState>
                }
              />
            </Route>
          </Routes>

      </BrowserRouter>
    </Boundary>
  )
}
