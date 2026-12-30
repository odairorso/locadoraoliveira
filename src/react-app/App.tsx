import { lazy, Suspense } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/react-app/contexts/AuthContext";
import { ThemeProvider } from "@/react-app/contexts/ThemeContext";
import Layout from "@/react-app/components/Layout";

const HomePage = lazy(() => import("@/react-app/pages/Home"));
const ClientesPage = lazy(() => import("@/react-app/pages/Clientes"));
const VeiculosPage = lazy(() => import("@/react-app/pages/Veiculos"));
const LocacoesPage = lazy(() => import("@/react-app/pages/Locacoes"));
const ManutencaoPage = lazy(() => import("@/react-app/pages/Manutencao"));
const RelatoriosPage = lazy(() => import("@/react-app/pages/Relatorios"));
const ChecklistDashboard = lazy(() => import("@/react-app/pages/ChecklistDashboard"));
const VistoriaForm = lazy(() => import("@/react-app/pages/VistoriaForm"));
const VistoriaDetalhes = lazy(() => import("@/react-app/pages/VistoriaDetalhes"));
const CatalogoClientePage = lazy(() => import("@/react-app/pages/CatalogoCliente"));
const LoginPage = lazy(() => import("@/react-app/pages/Login"));
const ConfiguracoesPage = lazy(() => import("@/react-app/pages/Configuracoes"));
const ReservasPage = lazy(() => import("@/react-app/pages/Reservas"));
const MeuPerfilPage = lazy(() => import("@/react-app/pages/MeuPerfil"));
const CalendarioFrotaPage = lazy(() => import("@/react-app/pages/CalendarioFrota"));

function PageLoader() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center">
      <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function AppRoutes() {
  const { isFuncionario, isAdmin, isCliente, user, loading } = useAuth();
  const isLoggedIn = !!user || isFuncionario || isCliente;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#070a12] flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-12 h-12 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-amber-400 font-bold text-sm tracking-wide">Carregando Sistema Oliveira...</p>
        </div>
      </div>
    );
  }

  return (
    <Layout>
      <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Rota inicial: se funcionário/dono abre Dashboard, se cliente abre Catálogo, se visitante abre Login */}
        <Route path="/" element={
          isFuncionario 
            ? <HomePage /> 
            : (isCliente ? <CatalogoClientePage /> : <LoginPage />)
        } />
        <Route path="/catalogo" element={<CatalogoClientePage />} />
        <Route path="/login" element={<LoginPage />} />
        {/* Meu Perfil — disponível para qualquer usuário logado */}
        <Route path="/meu-perfil" element={isLoggedIn ? <MeuPerfilPage /> : <LoginPage />} />
        
        {/* Rotas restritas para Dono e Funcionários */}
        <Route path="/reservas" element={isFuncionario ? <ReservasPage /> : <Navigate to="/login" replace />} />
        <Route path="/calendario" element={isFuncionario ? <CalendarioFrotaPage /> : <Navigate to="/login" replace />} />
        <Route path="/clientes" element={isFuncionario ? <ClientesPage /> : <Navigate to="/login" replace />} />
        <Route path="/veiculos" element={isFuncionario ? <VeiculosPage /> : <Navigate to="/login" replace />} />
        <Route path="/locacoes" element={isFuncionario ? <LocacoesPage /> : <Navigate to="/login" replace />} />
        <Route path="/manutencao" element={isFuncionario ? <ManutencaoPage /> : <Navigate to="/login" replace />} />
        <Route path="/checklist" element={isFuncionario ? <ChecklistDashboard /> : <Navigate to="/login" replace />} />
        <Route path="/checklist/novo" element={isFuncionario ? <VistoriaForm /> : <Navigate to="/login" replace />} />
        <Route path="/checklist/visualizar/:id" element={isFuncionario ? <VistoriaDetalhes /> : <Navigate to="/login" replace />} />
        <Route path="/checklist/editar/:id" element={isFuncionario ? <VistoriaForm /> : <Navigate to="/login" replace />} />
        
        {/* Rota exclusiva do Dono / Admin */}
        <Route path="/relatorios" element={isAdmin ? <RelatoriosPage /> : <Navigate to="/login" replace />} />
        <Route path="/configuracoes" element={isAdmin ? <ConfiguracoesPage /> : <Navigate to="/login" replace />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </Layout>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Router>
          <AppRoutes />
        </Router>
      </AuthProvider>
    </ThemeProvider>
  );
}