import { AdminConsole } from './pages/AdminPage';
import { EmployeePortal } from './pages/EmployeePortal';
import { isAdminRoute, useRoute } from './router';

/** Two separate apps on one bundle: the employee portal (#/) and the admin console (#/admin). */
export function App() {
  const route = useRoute();
  return isAdminRoute(route) ? <AdminConsole route={route} /> : <EmployeePortal />;
}
