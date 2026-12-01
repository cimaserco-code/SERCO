import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from '@/components/ProtectedRoute';
import { PermissionsProvider } from '@/lib/PermissionsContext';
import { SedeScopeProvider } from '@/hooks/useSedeScope';
import Layout from '@/components/Layout';
import Home from '@/pages/Home';
import Empleados from '@/pages/Empleados';
import Asistencias from '@/pages/Asistencias';
import Servicios from '@/pages/Servicios';
import Cobros from '@/pages/Cobros';
import Inventario from '@/pages/Inventario';
import Documentos from '@/pages/Documentos';
import Plantilla from '@/pages/Plantilla';
import Egresos from '@/pages/Egresos';
import Overview from '@/pages/Overview';
import Agenda from '@/pages/Agenda';
import Atencion from '@/pages/Atencion';
import Nominas from '@/pages/Nominas';
import Administracion from '@/pages/Administracion';
import AdminUsuarios from '@/pages/admin/Usuarios';
import AdminRoles from '@/pages/admin/Roles';
import AdminSedes from '@/pages/admin/Sede';
import AdminComunicados from '@/pages/admin/Comunicados';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import RegistroAsistenciaQR from '@/pages/RegistroAsistenciaQR';
import ErrorBoundary from '@/components/ErrorBoundary';
import VersionBadge from "@/components/VersionBadge";
import ClientLayout from '@/components/cliente/ClientLayout';
import ClientHome from '@/pages/cliente/ClientHome';
import ClientAgenda from '@/pages/cliente/ClientAgenda';
import ClientAtencion from '@/pages/cliente/ClientAtencion';
import DirectorioResidente from '@/pages/cliente/DirectorioResidente';

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  // Handle authentication errors
  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      // Redirect to login automatically
      navigateToLogin();
      return null;
    }
  }

  // Render the main app
  return (
    <PermissionsProvider>
      <SedeScopeProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/registro-asistencia" element={<RegistroAsistenciaQR />} />
          <Route path="/residente/:id" element={<DirectorioResidente />} />
          <Route path="/directorio/:id" element={<DirectorioResidente />} />
          <Route element={<ProtectedRoute unauthenticatedElement={<Navigate to="/login" replace />} />}>
            {/* Interfaz de Cliente (Portal de Clientes con 3 módulos: Inicio, Agenda, Atención) */}
            <Route path="/cliente" element={<ClientLayout />}>
              <Route index element={<ClientHome />} />
              <Route path="agenda" element={<ClientAgenda />} />
              <Route path="atencion" element={<ClientAtencion />} />
            </Route>

            <Route element={<Layout />}>
              <Route path="/" element={<Home />} />
              <Route path="/overview" element={<Overview />} />
              <Route path="/empleados" element={<Empleados />} />
              <Route path="/asistencias" element={<Asistencias />} />
              <Route path="/nominas" element={<Nominas />} />
              <Route path="/servicios" element={<Servicios />} />
              <Route path="/facturas" element={<Cobros />} />
              <Route path="/servicios/plantilla" element={<Plantilla />} />
              <Route path="/administracion" element={<Administracion />} />
              <Route path="/administracion/usuarios" element={<AdminUsuarios />} />
              <Route path="/administracion/roles" element={<AdminRoles />} />
              <Route path="/administracion/sedes" element={<AdminSedes />} />
              <Route path="/administracion/comunicados" element={<AdminComunicados />} />
              <Route path="/inventario" element={<Inventario />} />
              <Route path="/documentos" element={<Documentos />} />
              <Route path="/egresos" element={<Egresos />} />
              <Route path="/agenda" element={<Agenda />} />
              <Route path="/atencion" element={<Atencion />} />
            </Route>
          </Route>
          <Route path="*" element={<PageNotFound />} />
        </Routes>
      </SedeScopeProvider>
    </PermissionsProvider>
  );
};


function App() {

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ScrollToTop />
          <ErrorBoundary>
            <AuthenticatedApp />
          </ErrorBoundary>
          <Toaster />
          <VersionBadge />
        </Router>
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App
