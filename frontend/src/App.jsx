import { Navigate, Route, Routes } from 'react-router';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Properties from './pages/Properties';
import Customers from './pages/Customers';
import Leads from './pages/Leads';
import Rentals from './pages/Rentals';
import Buildings from './pages/Buildings';
import Invoices from './pages/Invoices';
import Arrears from './pages/Arrears';
import Messages from './pages/Messages';
import Maintenance from './pages/Maintenance';
import TenantApp from './pages/tenant/TenantApp';
import Reports from './pages/Reports';
import Settings from './pages/Settings';

function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return null;
  return user ? children : <Navigate to="/login" replace />;
}

function LoginRoute() {
  const { user, ready } = useAuth();
  if (!ready) return null;
  return user ? <Navigate to="/admin" replace /> : <Login />;
}

export default function App() {
  return (
    <Routes>
      <Route index element={<Landing />} />
      <Route path="login" element={<LoginRoute />} />
      <Route path="admin" element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="buildings" element={<Buildings />} />
        <Route path="properties" element={<Properties />} />
        <Route path="customers" element={<Customers />} />
        <Route path="leads" element={<Leads />} />
        <Route path="rentals" element={<Rentals />} />
        <Route path="invoices" element={<Invoices />} />
        <Route path="arrears" element={<Arrears />} />
        <Route path="messages" element={<Messages />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="tenant/*" element={<TenantApp />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
