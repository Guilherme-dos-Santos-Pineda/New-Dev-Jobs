import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToast } from '../components/Toast.jsx';
import { useCachedResource } from '../lib/useCachedResource.js';
import { useT } from '../lib/i18n.jsx';
import { scoreClass, gmailComposeUrl, LIMITE_URL, AREA_OPTIONS } from '../utils.js';
import { haQuanto } from '../lib/tempo.js';
import CartaoVagasLink from '../components/CartaoVagasLink.jsx';
import CartaoAnaliseCv from '../components/CartaoAnaliseCv.jsx';
import WizardInicial from '../components/WizardInicial.jsx';
import PerguntaRetorno from '../components/PerguntaRetorno.jsx';
import { marcarVoltaParaVagas } from '../lib/voltarParaVagas.js';
import CommunityBanner from '../components/CommunityBanner.jsx';
import PedidoFeedback from '../components/PedidoFeedback.jsx';
import ConviteAutomatico from '../components/ConviteAutomatico.jsx';
import AvisoPoucaVaga from '../components/AvisoPoucaVaga.jsx';
import OfertaPlano, { diaDoFim } from '../components/OfertaPlano.jsx';
import Notificacoes from '../components/Notificacoes.jsx';
import AutoEnvio from '../components/AutoEnvio.jsx';
import PerfisSeletor from '../components/PerfisSeletor.jsx';
import { PLANOS_PAGOS_ATIVOS } from '../lib/flags.js';

// =========================
// Vagas para você (a tela inicial)
// =========================
// Feedback real (29/10/2026): "muita informação", "não entendo para que serve",
// "cadê o botão de enviar", "sumiu o envio automático". A tela tem DUAS coisas:
//
//   1. Um cartão grande com a ação principal: mandar o currículo para as
//      melhores vagas de hoje de uma vez (envio automático pelo Gmail). Sem Gmail
//      conectado, o mesmo lugar vira "Conectar Gmail". É o botão que a pessoa
//      procura ao abrir o app.
//   2. A lista das vagas, enxuta: título, empresa, quando, compatibilidade e
//      "Enviar". Área, nível, modalidade e o post aparecem ao abrir a vaga.
//
// A lista é CONGELADA ao carregar: enviar ou dar 👎 marca a linha em vez de
// recalcular, senão a vaga some debaixo do dedo e leva junto o "desfazer".

const POR_PAGINA = 20;
const MIN_AUTO = 50; // o mesmo corte do envio automático no backend (routes/queue.js)
const AREA_NOME = Object.fromEntries(AREA_OPTIONS.map((a) => [a.value, a.label]));
const NIVEL_NOME = { estagio: 'Estágio', junior: 'Júnior', pleno: 'Pleno', senior: 'Sênior', lead: 'Tech Lead', manager: 'Gerência' };
const MOD_NOME = { remoto: 'Remoto', hibrido: 'Híbrido', presencial: 'Presencial' };

export default function Dashboard() {
    const { user, refreshUser, googleConfigured } = useAuth();
    const { t } = useT();
    const toast = useToast();
    const { data: profData } = useCachedResource('profile', () => api.getProfile());
    const profile = profData?.profile;

    // Sem área escolhida o feed não tem o que filtrar: o assistente vem antes.
    // Declarado antes do JSX que usa (no-use-before-define já derrubou o app).
    const [wizardFeito, setWizardFeito] = useState(false);
    const mostraWizard = !wizardFeito && !!profData && !(profile?.areas?.length);

    const [lista, setLista] = useState(null);
    const [estado, setEstado] = useState({});       // id -> 'enviado' | 'aberto' | 'removido'
    const [likes, setLikes] = useState(new Set());
    const [feedbackLigado, setFeedbackLigado] = useState(false);
    const [motivos, setMotivos] = useState({});
    const [pedindoMotivo, setPedindoMotivo] = useState(null);
    const [aberta, setAberta] = useState(null);
    const [textoCompleto, setTextoCompleto] = useState({});
    const [mostrar, setMostrar] = useState(POR_PAGINA);
    const [busca, setBusca] = useState('');
    // Ordem da lista (pedido de usuário, 19/11/2026: "1,5 mil vagas, queria as mais aderentes
    // primeiro"). O padrão continua recente primeiro; a escolha fica neste aparelho.
    const [ordem, setOrdem] = useState(() => { try { return localStorage.getItem('vagasOrdem') || 'recentes'; } catch { return 'recentes'; } });
    function mudarOrdem(o) {
        setOrdem(o);
        setMostrar(POR_PAGINA);
        try { localStorage.setItem('vagasOrdem', o); } catch { /* sem armazenamento: vale só agora */ }
    }
    const [ocupado, setOcupado] = useState(null);
    const [fila, setFila] = useState(null);
    // "Quero ver o que vai ser enviado" (02/11/2026): o email pronto de UMA vaga,
    // antes de mandar. Sem o endereço do recrutador (o servidor não devolve).
    const [previa, setPrevia] = useState(null); // { vaga, dados, erro }
    const [iniciando, setIniciando] = useState(false);
    const trava = useRef(false);
    const poll = useRef(null);
    const estavaEnviando = useRef(false);

    // Segundo perfil (plano pago): qual feed a pessoa está vendo. O envio sai por ele.
    const [perfis, setPerfis] = useState(null);
    const [perfilVer, setPerfilVer] = useState(() => { try { return localStorage.getItem('vagasPerfil') || null; } catch { return null; } });
    function verPerfil(id) {
        if (String(id || '') === String(perfilVer || '')) return;
        setLista(null);
        setPerfilVer(id || null);
        try { id ? localStorage.setItem('vagasPerfil', id) : localStorage.removeItem('vagasPerfil'); } catch { /* vale só agora */ }
    }
    useEffect(() => {
        api.perfis().then((r) => {
            setPerfis(r);
            // Perfil apagado ou plano vencido: volta para o principal.
            if (perfilVer && !(r.extra?.ativo && String(r.extra.id) === String(perfilVer))) verPerfil(null);
        }).catch(() => { if (perfilVer) verPerfil(null); });
    }, []);
    const extraVendo = perfilVer && perfis?.extra?.ativo && String(perfis.extra.id) === String(perfilVer) ? perfis.extra : null;

    async function carregar() {
        try {
            const r = await api.getMatches(perfilVer);
            // Mais recente primeiro, pela data de verdade (a API ordena só por compatibilidade,
            // e o topo virava vaga de 135 dias). Até 02/12/2026 era por faixa (semana, mês,
            // resto) e, dentro dela, por compatibilidade: vaga de ontem ficava abaixo de uma
            // de 6 dias, e a lista parecia embaralhada (relato de pagante).
            // A vaga colada por link (ColarLink) fica no topo: foi a pessoa que trouxe.
            setLista((r.matches || []).slice().sort((a, b) => (b.colada ? 1 : 0) - (a.colada ? 1 : 0) || new Date(b.createdAt) - new Date(a.createdAt) || b.matchScore - a.matchScore));
            setEstado({});
            setMostrar(POR_PAGINA);
        } catch (e) { toast.show(e.message, 'error'); setLista([]); }
    }
    useEffect(() => { if (!mostraWizard && profData) carregar(); }, [mostraWizard, !!profData, perfilVer]);
    useEffect(() => {
        api.jobFeedbackMine().then((r) => {
            setFeedbackLigado(!!r.disponivel);
            setLikes(new Set(r.likes || []));
            setMotivos(r.motivos || {});
        }).catch(() => {});
    }, []);

    // Envio automático em andamento: acompanha até acabar (também depois de F5).
    function pararPoll() { if (poll.current) { clearInterval(poll.current); poll.current = null; } }
    async function lerFila() {
        try {
            const { status } = await api.queueStatus();
            setFila(status);
            if (!status.active) {
                pararPoll();
                refreshUser().catch(() => {});
                // Acabou de terminar: as enviadas saem do feed, então recarrega.
                if (estavaEnviando.current) {
                    estavaEnviando.current = false;
                    carregar();
                    if (status.sent || !status.failed) toast.show(t('Envio concluído: {n} currículos enviados.', { n: status.sent }));
                }
            } else estavaEnviando.current = true;
            return status;
        } catch { return null; }
    }
    function acompanhar() { pararPoll(); lerFila(); poll.current = setInterval(() => { if (!document.hidden) lerFila(); }, 4000); }
    useEffect(() => { lerFila().then((s) => { if (s?.active) acompanhar(); }); return pararPoll; }, []);

    const restam = Math.max(0, user?.usage?.remainingToday ?? 0);
    const limite = user?.usage?.dailyLimit ?? 0;
    const conectado = !!user?.googleConnected;
    const temCv = extraVendo ? !!extraVendo.perfil?.cvName : !!user?.hasCv;
    const envioDireto = conectado && temCv && !!user?.planLimits?.allowManual;
    const boas = (lista || []).filter((v) => v.matchScore >= MIN_AUTO && !estado[v.id]);
    const quantasAuto = Math.min(restam, boas.length);
    const enviando = !!fila?.active;
    // Plano grátis com venda aberta: no fim da cota, oferece o Automático.
    const semAutomatico = !user?.planLimits?.autoSend && (PLANOS_PAGOS_ATIVOS || !!user?.podeComprar);
    // O envio derrubou a conexão: sem isto o cartão só volta a pedir o Gmail, e a
    // pessoa conecta a mesma conta de novo sem saber o que aconteceu.
    const erroFila = !conectado && !enviando ? fila?.items?.filter((i) => i.status === 'failed').at(-1)?.error : null;

    async function enviarAutomatico() {
        if (iniciando || !quantasAuto) return;
        setIniciando(true);
        try {
            // A seleção é a mesma que a pessoa vê: as primeiras boas da lista.
            // Com escolha manual liberada, manda exatamente as que a pessoa vê; sem
            // ela (planos pagos ligados, plano grátis), o servidor escolhe sozinho
            // pela mesma regra (recentes, depois compatibilidade).
            const ids = boas.slice(0, quantasAuto).map((v) => v.id);
            if (user?.planLimits?.allowManual) await api.queueStart('manual', ids, perfilVer);
            else await api.queueStart('auto', undefined, perfilVer);
            setEstado((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, 'fila'])) }));
            toast.show(t('Pronto. Seu currículo vai sair para {n} vagas, uma a cada 1 ou 2 minutos.', { n: ids.length }));
            acompanhar();
        } catch (e) { toast.show(e.message, 'error'); }
        finally { setIniciando(false); }
    }

    async function pararEnvio() {
        try { await api.queueStop(); toast.show(t('Envio parado. O que já saiu continua enviado.')); lerFila(); }
        catch (e) { toast.show(e.message, 'error'); }
    }

    async function conectarGmail() {
        try {
            if (!googleConfigured) { toast.show(t('Conexão com o Google indisponível no momento.'), 'error'); return; }
            const { url } = await api.googleAuthUrl();
            marcarVoltaParaVagas();
            window.location.href = url;
        } catch (e) { toast.show(e.message, 'error'); }
    }

    // `editado` vem da prévia: assunto e texto só desta vaga.
    async function enviar(vaga, editado = null) {
        if (trava.current || restam <= 0) return;
        trava.current = true;
        setOcupado(vaga.id);
        // A aba abre ANTES do await: window.open depois de resposta de rede perde
        // o vínculo com o clique e o navegador bloqueia como popup.
        const aba = envioDireto ? null : window.open('', '_blank');
        try {
            if (envioDireto) {
                await api.apply(vaga.id, editado, perfilVer);
                setEstado((s) => ({ ...s, [vaga.id]: 'enviado' }));
                toast.show(t('Currículo enviado para {empresa}.', { empresa: vaga.company || t('o recrutador') }));
            } else {
                const pronto = await api.composeJob(vaga.id);
                const email = editado ? { ...pronto, subject: editado.subject, body: editado.body } : pronto;
                const url = gmailComposeUrl(email);
                if (aba && url.length <= LIMITE_URL) aba.location = url; else aba?.close();
                setEstado((s) => ({ ...s, [vaga.id]: 'aberto' }));
                toast.show(t('Abrimos o email no seu Gmail. Anexe o currículo e envie.'));
            }
            refreshUser().catch(() => {});
        } catch (e) {
            aba?.close();
            toast.show(e.message, 'error');
            // O envio pode ter desconectado o Gmail: o cartão de cima precisa saber.
            refreshUser().catch(() => {});
        } finally {
            trava.current = false;
            setOcupado(null);
        }
    }

    async function votar(vaga, voto, motivo) {
        setPedindoMotivo(null);
        try {
            await api.jobFeedback(vaga.id, voto, motivo);
            if (voto === -1) setEstado((s) => ({ ...s, [vaga.id]: 'removido' }));
            if (voto === 0) setEstado((s) => { const n = { ...s }; delete n[vaga.id]; return n; });
            setLikes((l) => { const n = new Set(l); voto === 1 ? n.add(String(vaga.id)) : n.delete(String(vaga.id)); return n; });
        } catch (e) { toast.show(e.message, 'error'); }
    }

    async function verEmail(vaga) {
        if (!vaga) return;
        setPrevia({ vaga, dados: null });
        try {
            const { preview } = await api.previewApplication({ jobId: vaga.id, ...(perfilVer ? { perfilId: perfilVer } : {}) });
            setPrevia((p) => (p?.vaga?.id === vaga.id ? { ...p, dados: preview } : p));
        } catch (e) { setPrevia((p) => (p?.vaga?.id === vaga.id ? { ...p, erro: e.message } : p)); }
    }

    async function abrirVaga(id) {
        if (aberta === id) { setAberta(null); return; }
        setAberta(id);
        if (textoCompleto[id] !== undefined) return;
        try {
            const { job } = await api.getJob(id);
            setTextoCompleto((d) => ({ ...d, [id]: job?.description || '' }));
        } catch { setTextoCompleto((d) => ({ ...d, [id]: null })); }
    }

    const nome = user?.name?.split(' ')[0] || '';
    // Busca por cargo ou empresa (pedido de usuário, 16/11/2026), sem acento, na lista já carregada.
    const semAcento = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const termo = semAcento(busca.trim());
    const achadas = termo ? (lista || []).filter((v) => semAcento(`${v.title} ${v.company}`).includes(termo)) : (lista || []);
    // "Mais compatíveis": a lista congelada só muda de ordem, as marcas de enviado continuam.
    const filtrada = ordem === 'compativeis'
        ? achadas.slice().sort((a, b) => b.matchScore - a.matchScore || new Date(b.createdAt) - new Date(a.createdAt))
        : achadas;
    const visiveis = filtrada.slice(0, mostrar);

    return (
        <div className="page vagas-hoje">
            <div className="page-head">
                <h1>{nome ? t('Vagas para você, {name}', { name: nome }) : t('Vagas para você')}</h1>
                <p>{t('Vagas postadas por recrutadores, com o contato deles.')}</p>
            </div>

            {mostraWizard && (
                <WizardInicial onPronto={() => setWizardFeito(true)} onPular={() => setWizardFeito(true)} />
            )}

            {!mostraWizard && (<>
                <PerfisSeletor dados={perfis} ativo={extraVendo ? extraVendo.id : null} onTrocar={verPerfil} soAtivos />
                {erroFila && (
                    <div className="card vh-retorno">
                        <div className="vh-retorno-txt">
                            <div className="vh-retorno-titulo"><i className="ti ti-alert-triangle" /> {t('Seu currículo não foi enviado')}</div>
                            <div className="muted">{erroFila}</div>
                        </div>
                    </div>
                )}

                {/* ---- A ação principal ---- */}
                <div className="card vh-hero">
                    {enviando ? (<>
                        <div className="vh-hero-txt">
                            <div className="vh-hero-titulo"><i className="ti ti-loader-2 spin" /> {t('Enviando seu currículo…')}</div>
                            <div className="vh-hero-sub">{t('{feitos} de {total} enviados. Pode fechar a página, o envio continua.', { feitos: fila.sent, total: fila.total })}</div>
                            <div className="progress" style={{ marginTop: 10 }}><span style={{ width: `${Math.round(((fila.sent + fila.failed + fila.skipped) / (fila.total || 1)) * 100)}%` }} /></div>
                        </div>
                        <button className="btn ghost" onClick={pararEnvio}><i className="ti ti-player-stop" /> {t('Parar')}</button>
                    </>) : restam <= 0 ? (<>
                        {/* Acabou a cota: em vez de só "volte amanhã", dois jeitos de mandar mais.
                            O 429 do servidor não muda (avisoDoLimite); isto é só a tela. */}
                        <div className="vh-hero-txt">
                            <div className="vh-hero-titulo"><i className="ti ti-circle-check" /> {t('Você já mandou os {n} currículos de hoje.', { n: limite })}</div>
                            <div className="vh-hero-sub">{t('A contagem zera às 21h, horário de Brasília. As vagas continuam aqui.')}</div>
                            <div className="vh-hero-sub">
                                {semAutomatico && user?.promocao
                                    ? t('Quer mandar mais? Na {nome}, o Automático vale {dias} dias por R$ 10 (até {fim}): 50 envios por dia e o currículo saindo sozinho às 9h. Ou indique um amigo: vocês dois ganham +10 envios por dia por 7 dias.', { nome: user.promocao.nome, dias: 30 + user.promocao.diasExtra, fim: diaDoFim(user.promocao) })
                                    : semAutomatico
                                    ? t('Quer mandar mais? Com o Automático são 50 por dia, por R$ 10 em 30 dias. Ou indique um amigo: vocês dois ganham +10 envios por dia por 7 dias.')
                                    : t('Quer mandar mais? Indique um amigo: vocês dois ganham +10 envios por dia por 7 dias.')}
                            </div>
                        </div>
                        <div className="vh-limite-acoes">
                            {semAutomatico && <Link className="btn primary vh-hero-btn" to="/app/assinatura"><i className="ti ti-crown" /> {user?.promocao ? t('Automático: {dias} dias por R$ 10', { dias: 30 + user.promocao.diasExtra }) : t('Automático: 50 por dia')}</Link>}
                            <Link className={`btn ${semAutomatico ? '' : 'primary '}vh-hero-btn`} to="/app/indicar"><i className="ti ti-gift" /> {t('Indicar um amigo')}</Link>
                        </div>
                    </>) : !conectado ? (<>
                        <div className="vh-hero-txt">
                            <div className="vh-hero-titulo">{t('Envio automático')}</div>
                            <div className="vh-hero-sub">{t('Conecte seu Gmail e a gente manda seu currículo para as melhores vagas, com o seu nome. Só pedimos permissão para enviar, nunca para ler.')}</div>
                            <div className="vh-hero-sub">{t('Na tela do Google, marque a caixinha de enviar email.')}</div>
                            <button type="button" className="link-sutil vh-ver-email" onClick={() => verEmail(boas[0] || lista?.[0])}>
                                <i className="ti ti-eye" /> {t('Ver como fica o email')}
                            </button>
                        </div>
                        <button className="btn primary vh-hero-btn" onClick={conectarGmail}><i className="ti ti-brand-google" /> {t('Conectar Gmail')}</button>
                    </>) : !temCv ? (<>
                        <div className="vh-hero-txt">
                            <div className="vh-hero-titulo">{t('Falta só o seu currículo')}</div>
                            <div className="vh-hero-sub">{t('Ele vai anexado em cada email. É um PDF, leva 10 segundos.')}</div>
                        </div>
                        <Link className="btn primary vh-hero-btn" to={extraVendo ? `/app/perfil?perfil=${encodeURIComponent(extraVendo.id)}` : '/app/perfil'}><i className="ti ti-file-upload" /> {t('Anexar currículo')}</Link>
                    </>) : quantasAuto > 0 ? (<>
                        <div className="vh-hero-txt">
                            <div className="vh-hero-titulo">{t('Mandar meu currículo para as {n} melhores vagas de hoje', { n: quantasAuto })}</div>
                            <div className="vh-hero-sub">{t('Sai do seu Gmail, com o seu nome, uma vaga a cada 1 ou 2 minutos. Você pode parar quando quiser.')}</div>
                            <button type="button" className="link-sutil vh-ver-email" onClick={() => verEmail(boas[0] || lista?.[0])}>
                                <i className="ti ti-eye" /> {t('Ver como fica o email')}
                            </button>
                        </div>
                        <button className="btn primary vh-hero-btn" disabled={iniciando} onClick={enviarAutomatico}>
                            <i className={`ti ${iniciando ? 'ti-loader-2 spin' : 'ti-send'}`} /> {t('Enviar agora')}
                        </button>
                    </>) : (
                        <div className="vh-hero-txt">
                            <div className="vh-hero-titulo">{t('Nenhuma vaga muito compatível agora')}</div>
                            <div className="vh-hero-sub">{t('O envio automático só manda para vagas que combinam bem com você. Escolha abaixo ou ajuste seu perfil.')}</div>
                        </div>
                    )}
                </div>
                {!enviando && restam > 0 && (
                    <div className="vh-cota muted">{t('{r} de {n} envios livres hoje', { r: restam, n: limite })} · <Link to="/app/perfil" className="link-sutil">{t('Ajustar o que eu procuro')}</Link></div>
                )}

                <AutoEnvio style={{ marginBottom: 14 }} />
                <PerguntaRetorno />
                <PedidoFeedback />
                <AvisoPoucaVaga onMudou={() => carregar()} />
                <OfertaPlano />
                <Notificacoes modo="convite" />
                {/* Na promoção a OfertaPlano já convida: dois cartões de venda seguidos é demais. */}
                {!user?.promocao && <ConviteAutomatico />}
                <CommunityBanner variant="button" style={{ marginBottom: 14 }} />
                <CartaoVagasLink />
                <CartaoAnaliseCv />

                {/* ---- As vagas ---- */}
                {lista === null ? (
                    <div className="card" style={{ marginTop: 10, padding: 18 }}>
                        <div className="skeleton sk-line" /><div className="skeleton sk-line" style={{ width: '70%' }} /><div className="skeleton sk-line" style={{ width: '85%' }} />
                    </div>
                ) : lista.length === 0 ? (
                    <div className="card empty" style={{ marginTop: 10, padding: 34 }}>
                        <i className="ti ti-mood-search" />
                        <div style={{ fontWeight: 600, marginBottom: 4 }}>{t('Nenhuma vaga combina com você agora.')}</div>
                        <div className="muted" style={{ fontSize: 13, marginBottom: 14 }}>{t('Entram vagas novas todos os dias. Se quiser ver mais, afrouxe os filtros.')}</div>
                        <Link to="/app/perfil" className="btn sm">{t('Ajustar o que eu procuro')}</Link>
                    </div>
                ) : (<>
                    <div className="vl-busca" style={{ margin: '10px 0 8px' }}>
                        <i className="ti ti-search" />
                        <input className="input" value={busca} onChange={(e) => { setBusca(e.target.value); setMostrar(POR_PAGINA); }}
                            placeholder={t('Buscar por cargo ou empresa')} aria-label={t('Buscar por cargo ou empresa')} />
                    </div>
                    <div className="vh-ordem">
                        <span className="muted">{t('{n} vagas', { n: filtrada.length.toLocaleString('pt-BR') })}</span>
                        <div className="chips" role="group" aria-label={t('Ordenar')}>
                            <button type="button" className={`chip toggle ${ordem === 'recentes' ? 'on' : ''}`} onClick={() => mudarOrdem('recentes')}>
                                <i className="ti ti-clock" /> {t('Mais recentes')}
                            </button>
                            <button type="button" className={`chip toggle ${ordem === 'compativeis' ? 'on' : ''}`} onClick={() => mudarOrdem('compativeis')}>
                                <i className="ti ti-sort-descending" /> {t('Mais compatíveis')}
                            </button>
                        </div>
                    </div>
                    {termo && !filtrada.length && (
                        <div className="card empty" style={{ padding: 22 }}>{t('Nenhuma vaga sua com "{q}".', { q: busca.trim() })}</div>
                    )}
                    {filtrada.length > 0 && <div className="card lista-card vh-lista">
                        {visiveis.map((v) => {
                            const st = estado[v.id];
                            if (st === 'removido') {
                                return (
                                    <div key={v.id} className="vh-removida">
                                        <span>{t('Vaga tirada da sua lista.')}</span>
                                        <button className="btn ghost sm" onClick={() => votar(v, 0)}>{t('Desfazer')}</button>
                                    </div>
                                );
                            }
                            const curtiu = likes.has(String(v.id));
                            const aberto = aberta === v.id;
                            return (
                                <div key={v.id} className={`vh-vaga ${st ? 'feita' : ''}`}>
                                    <div className="vh-linha">
                                        <button className="vh-info" onClick={() => abrirVaga(v.id)} aria-expanded={aberto}>
                                            <span className="vh-titulo">{v.title || t('Vaga')}{v.colada && <span className="badge info vh-colada">{t('Você colou')}</span>}</span>
                                            <span className="vh-sub">
                                                {[v.company, haQuanto(v.createdAt)].filter(Boolean).join(' · ')}
                                                {' · '}<span className={`vh-match ${scoreClass(v.matchScore)}`}>{t('{n}% compatível', { n: v.matchScore })}</span>
                                            </span>
                                            {v.mesesPost && !st && <span className="badge warn vh-antigo"><i className="ti ti-clock" /> {t('Post de {n} meses: o email pode não existir mais', { n: v.mesesPost })}</span>}
                                        </button>
                                        {feedbackLigado && !st && (
                                            <span className="vh-votos">
                                                <button className={`vh-voto ${curtiu ? 'on' : ''}`} aria-pressed={curtiu} title={t('Gostei, quero mais assim')}
                                                    aria-label={t('Gostei, quero mais assim')} onClick={() => votar(v, curtiu ? 0 : 1)}>
                                                    <i className="ti ti-thumb-up" />
                                                </button>
                                                <button className="vh-voto" title={t('Não serve, tirar da lista')} aria-label={t('Não serve, tirar da lista')}
                                                    onClick={() => setPedindoMotivo(pedindoMotivo === v.id ? null : v.id)}>
                                                    <i className="ti ti-thumb-down" />
                                                </button>
                                            </span>
                                        )}
                                        <span className="vh-acoes">
                                            {st === 'enviado' ? <span className="badge ok"><i className="ti ti-check" /> {t('Enviado')}</span>
                                                : st === 'fila' ? <span className="badge info"><i className="ti ti-clock" /> {t('Na fila')}</span>
                                                : st === 'aberto' ? <span className="badge info"><i className="ti ti-external-link" /> {t('Aberto no Gmail')}</span>
                                                : (
                                                    <button className="btn sm" disabled={restam <= 0 || ocupado === v.id} onClick={() => enviar(v)}>
                                                        <i className={`ti ${ocupado === v.id ? 'ti-loader-2 spin' : 'ti-send'}`} /> {t('Enviar')}
                                                    </button>
                                                )}
                                        </span>
                                    </div>

                                    {pedindoMotivo === v.id && (
                                        <div className="vh-motivos">
                                            <span className="muted" style={{ fontSize: 12.5 }}>{t('O que não serve?')}</span>
                                            {Object.entries(motivos).map(([k, rotulo]) => (
                                                <button key={k} className="chip toggle" onClick={() => votar(v, -1, k)}>{t(rotulo)}</button>
                                            ))}
                                        </div>
                                    )}

                                    {aberto && (
                                        <div className="vh-detalhe">
                                            <div className="vh-chips">
                                                {v.area && v.area !== 'other' && <span className="chip muted">{AREA_NOME[v.area] || v.area}</span>}
                                                {v.level && <span className="chip muted">{NIVEL_NOME[v.level] || v.level}</span>}
                                                {(v.mods || []).map((m) => <span key={m} className="chip muted">{MOD_NOME[m] || m}</span>)}
                                                {v.salario && <span className="chip muted"><i className="ti ti-cash" /> {v.salario}</span>}
                                                {v.location
                                                    ? <span className="chip muted">{v.location}</span>
                                                    : !(v.mods || []).includes('remoto') && <span className="chip muted">{t('Local não informado')}</span>}
                                            </div>
                                            <div className="det-descricao">{textoCompleto[v.id] ?? v.description ?? t('Carregando…')}</div>
                                            <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => verEmail(v)}>
                                                <i className="ti ti-mail-opened" /> {t('Ver o email que vai sair')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>}
                    {filtrada.length > mostrar && (
                        <button className="btn ghost block" style={{ marginTop: 12 }} onClick={() => setMostrar((n) => n + POR_PAGINA)}>
                            {t('Mostrar mais vagas')}
                        </button>
                    )}
                </>)}
            </>)}
            {previa && (
                <div className="modal-overlay" onClick={() => setPrevia(null)}>
                    <div className="modal det email-previa" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('O email que vai sair')}>
                        <div className="det-topo">
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <h3>{t('O email que vai sair')}</h3>
                                <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{previa.vaga.title}{previa.vaga.company ? ` · ${previa.vaga.company}` : ''}</div>
                            </div>
                            <button className="close" onClick={() => setPrevia(null)} aria-label={t('Fechar')}><i className="ti ti-x" /></button>
                        </div>
                        <div className="modal-body">
                            {previa.erro ? (
                                <div className="notice danger" style={{ margin: 20 }}><i className="ti ti-alert-circle" />{previa.erro}</div>
                            ) : !previa.dados ? (
                                <div style={{ padding: 24 }}><div className="skeleton sk-line" /><div className="skeleton sk-line" style={{ width: '70%' }} /></div>
                            ) : (<>
                                <div className="ep-cab">
                                    <div><span>{t('De')}</span><b>{previa.dados.fromName || t('Você')}</b> {conectado ? <span className="muted">&lt;{previa.dados.from}&gt;</span> : <span className="muted">{t('(seu Gmail)')}</span>}</div>
                                    <div><span>{t('Para')}</span><b>{t('quem postou a vaga')}{previa.dados.company ? ` (${previa.dados.company})` : ''}</b> <span className="muted">{t('o endereço aparece quando você envia')}</span></div>
                                    <div><span>{t('Assunto')}</span>{previa.editando
                                        ? <input className="input ep-assunto" value={previa.assunto} maxLength={200} aria-label={t('Assunto')}
                                            onChange={(e) => setPrevia((p) => ({ ...p, assunto: e.target.value }))} />
                                        : <b>{previa.assunto ?? previa.dados.subject}</b>}</div>
                                </div>
                                {previa.editando ? (
                                    <div className="ep-editar">
                                        <textarea className="input" value={previa.corpo} rows={12} maxLength={10000} aria-label={t('Texto do email')}
                                            onChange={(e) => setPrevia((p) => ({ ...p, corpo: e.target.value }))} />
                                        <div className="hint">{t('Vale só para esta vaga. O modelo do seu perfil não muda.')}</div>
                                    </div>
                                ) : <div className="ep-corpo">{previa.corpo ?? previa.dados.text}</div>}
                                {previa.dados.emailIa && !previa.editando && previa.corpo == null && (
                                    <div className="hint"><i className="ti ti-sparkles" /> {t('A IA escreveu um parágrafo sobre esta vaga, só com o que está no seu currículo.')}</div>
                                )}
                                <div className="ep-anexo">
                                    {previa.dados.attachment
                                        ? <><i className="ti ti-paperclip" /> {previa.dados.attachment}</>
                                        : <span className="ep-sem-anexo"><i className="ti ti-alert-triangle" /> {t('Sem currículo anexado.')} <Link to="/app/perfil" className="link-sutil" onClick={() => setPrevia(null)}>{t('Anexar no perfil')}</Link></span>}
                                </div>
                            </>)}
                        </div>
                        <div className="modal-foot">
                            {previa.dados && !estado[previa.vaga.id] && !previa.editando && (
                                <button className="btn ghost sm" onClick={() => setPrevia((p) => ({ ...p, editando: true, assunto: p.assunto ?? p.dados.subject, corpo: p.corpo ?? p.dados.text }))}>
                                    <i className="ti ti-pencil" /> {t('Editar este email')}
                                </button>
                            )}
                            {previa.editando && (
                                <button className="btn ghost sm" onClick={() => setPrevia((p) => ({ ...p, editando: false, assunto: undefined, corpo: undefined }))}>
                                    {t('Desfazer edição')}
                                </button>
                            )}
                            {estado[previa.vaga.id] ? (
                                <span className="badge ok"><i className="ti ti-check" /> {t('Enviado')}</span>
                            ) : (
                                <button className="btn primary sm"
                                    disabled={!previa.dados || restam <= 0 || ocupado === previa.vaga.id || (previa.assunto != null && (!previa.assunto.trim() || !previa.corpo?.trim()))}
                                    onClick={async () => {
                                        const editado = previa.assunto != null ? { subject: previa.assunto, body: previa.corpo } : null;
                                        await enviar(previa.vaga, editado);
                                        setPrevia(null);
                                    }}>
                                    <i className="ti ti-send" /> {t('Enviar para esta vaga')}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
