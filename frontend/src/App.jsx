import { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { useAuth } from './auth.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import lazyWithReload from './lib/lazyWithReload.js';
import { PLANOS_PAGOS_ATIVOS } from './lib/flags.js';

// Páginas carregadas sob demanda — cada rota vira um chunk separado, então o
// bundle inicial não carrega o Admin (pesado) nem telas que o usuário pode
// nunca abrir. Login fica eager por ser o primeiro paint do deslogado.
//
// lazyWithReload (e não o `lazy` puro): depois de um deploy os chunks antigos
// deixam de existir, e uma aba já aberta travaria no spinner do Suspense.
const Signup = lazyWithReload(() => import('./pages/Signup.jsx'));
const ForgotPassword = lazyWithReload(() => import('./pages/ForgotPassword.jsx'));
const ResetPassword = lazyWithReload(() => import('./pages/ResetPassword.jsx'));
const Dashboard = lazyWithReload(() => import('./pages/Dashboard.jsx'));
const VagasLink = lazyWithReload(() => import('./pages/VagasLink.jsx'));
const Curriculo = lazyWithReload(() => import('./pages/Curriculo.jsx'));
const VersoesCurriculo = lazyWithReload(() => import('./pages/VersoesCurriculo.jsx'));
const AparenciaCurriculo = lazyWithReload(() => import('./pages/AparenciaCurriculo.jsx'));
const Applications = lazyWithReload(() => import('./pages/Applications.jsx'));
const Profile = lazyWithReload(() => import('./pages/Profile.jsx'));
const Feedback = lazyWithReload(() => import('./pages/Feedback.jsx'));
const Subscription = lazyWithReload(() => import('./pages/Subscription.jsx'));
const Admin = lazyWithReload(() => import('./pages/Admin.jsx'));
const Indicar = lazyWithReload(() => import('./pages/Indicar.jsx'));
const ConectarIA = lazyWithReload(() => import('./pages/ConectarIA.jsx'));

function PageFallback() {
    return <div className="center" style={{ minHeight: '60vh' }}><div className="spinner" /></div>;
}

// Com os planos pagos desligados a página nem existe, salvo para a conta de teste.
function Assinatura() {
    const { user } = useAuth();
    return PLANOS_PAGOS_ATIVOS || user?.podeComprar ? <Subscription /> : <Navigate to="/app" replace />;
}

export default function App() {
    return (
        <Suspense fallback={<PageFallback />}>
            <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Signup />} />
                <Route path="/forgot" element={<ForgotPassword />} />
                <Route path="/reset" element={<ResetPassword />} />
                <Route
                    path="/app"
                    element={
                        <ProtectedRoute>
                            <Layout />
                        </ProtectedRoute>
                    }
                >
                    <Route index element={<Dashboard />} />
                    <Route path="candidaturas" element={<Applications />} />
                    <Route path="links" element={<VagasLink />} />
                    <Route path="curriculo" element={<Curriculo />} />
                    <Route path="curriculo/versoes" element={<VersoesCurriculo />} />
                    <Route path="curriculo/aparencia" element={<AparenciaCurriculo />} />
                    <Route path="feedback" element={<Feedback />} />
                    <Route path="perfil" element={<Profile />} />
                    {/* Com os planos pagos desligados a página nem existe: link antigo cai nas vagas. */}
                    <Route path="assinatura" element={<Assinatura />} />
                    <Route path="admin" element={<Admin />} />
                    <Route path="indicar" element={<Indicar />} />
                    <Route path="mcp" element={<ConectarIA />} />
                    {/* compat: rotas antigas */}
                    <Route path="vagas" element={<Navigate to="/app" replace />} />
                    <Route path="configuracoes" element={<Navigate to="/app/perfil" replace />} />
                </Route>
                <Route path="*" element={<Navigate to="/app" replace />} />
            </Routes>
        </Suspense>
    );
}
