import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import '@fontsource/schibsted-grotesk/400.css'
import '@fontsource/schibsted-grotesk/700.css'
import '@fontsource/schibsted-grotesk/900.css'
import '@fontsource/martian-mono/400.css'
import '@fontsource/martian-mono/700.css'
import './styles.css'
import Home from './pages/Home.jsx'
import ClientOrder from './pages/ClientOrder.jsx'
import Tracking from './pages/Tracking.jsx'
import Kitchen from './pages/Kitchen.jsx'
import Manager from './pages/Manager.jsx'
import Admin from './pages/Admin.jsx'
import GroupOrder, { GroupStart } from './pages/GroupOrder.jsx'
import LoyaltyCard from './pages/LoyaltyCard.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/r/:slug" element={<ClientOrder />} />
        <Route path="/r/:slug/groupe" element={<GroupStart />} />
        <Route path="/groupe/:token" element={<GroupOrder />} />
        <Route path="/carte/:token" element={<LoyaltyCard />} />
        <Route path="/suivi/:id" element={<Tracking />} />
        <Route path="/cuisine/:slug" element={<Kitchen />} />
        <Route path="/gerant/:slug" element={<Manager />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
