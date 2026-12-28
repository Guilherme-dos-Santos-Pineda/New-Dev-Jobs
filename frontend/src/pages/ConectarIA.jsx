import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useT } from '../lib/i18n.jsx';
import { useToast } from '../components/Toast.jsx';

// =========================
// Conectar minha IA (backend/routes/mcp.js, teste com convidados desde 28/12/2026)
// =========================
// A chave aparece UMA vez, na hora de criar: no servidor fica só o hash. Por isso a
// tela a mantém até a pessoa sair, já dentro do comando que ela vai colar.
const dia = (d, lang) => new Date(d).toLocaleDateString(lang === 'en' ? 'en-US' : 'pt-BR');
const ENDERECO = 'https://newdevjobs.xyz/api/mcp';
const comandoClaude = (k) => `claude mcp add --transport http newdevjobs ${ENDERECO} --header "Authorization: Bearer ${k}"`;
const jsonCursor = (k) => JSON.stringify({ mcpServers: { newdevjobs: { url: ENDERECO, headers: { Authorization: `Bearer ${k}` } } } }, null, 2);

function Copiavel({ rotulo, texto }) {
    const { t } = useT();
    const [ok, setOk] = useState(false);
    async function copiar() {
        try {
            await navigator.clipboard.writeText(texto);
            setOk(true);
            setTimeout(() => setOk(false), 2500);
        } catch { window.prompt(t('Copie o texto:'), texto); }
    }
    return (
        <div style={{ marginTop: 14 }}>
            <div className="row" style={{ alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{rotulo}</span>
                <div className="spacer" />
                <button className="btn sm" onClick={copiar}><i className={`ti ${ok ? 'ti-check' : 'ti-copy'}`} /> {ok ? t('Copiado') : t('Copiar')}</button>
            </div>
            <pre className="mcp-codigo">{texto}</pre>
        </div>
    );
}

export default function ConectarIA() {
    const { user } = useAuth();
    const { t, lang } = useT();
    const toast = useToast();
    const [chave, setChave] = useState(undefined); // undefined = carregando, null = não tem
    const [texto, setTexto] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const trava = useRef(false);

    useEffect(() => { if (user?.mcp) api.minhaChaveMcp().then((r) => setChave(r.chave)).catch((e) => { toast.show(e.message, 'error'); setChave(null); }); }, [user?.mcp]);
    if (user && !user.mcp) return <Navigate to="/app" replace />;

    async function fazer(acao) {
        if (trava.current) return;
        trava.current = true;
        setOcupado(true);
        try { await acao(); } catch (e) { toast.show(e.message, 'error'); } finally { trava.current = false; setOcupado(false); }
    }
    function criar() {
        if (chave && !window.confirm(t('Criar uma chave nova? A atual para de funcionar na hora.'))) return;
        fazer(async () => { const r = await api.criarChaveMcp(); setTexto(r.texto); setChave(r.chave); });
    }
    function cancelar() {
        if (!window.confirm(t('Cancelar a chave? A sua IA perde o acesso na hora.'))) return;
        fazer(async () => { await api.cancelarChaveMcp(); setTexto(''); setChave(null); toast.show(t('Chave cancelada.'), 'success'); });
    }

    return (
        <div className="page" style={{ maxWidth: 760 }}>
            <div className="page-head">
                <h1>{t('Conectar minha IA')} <span className="badge info" style={{ verticalAlign: 'middle', letterSpacing: 0, marginLeft: 6 }}>{t('em teste')}</span></h1>
                <p>{t('Peça para o Claude, o Cursor ou outro programa com MCP ver as suas vagas, adaptar o currículo e enviar pelo seu Gmail.')}</p>
            </div>

            <div className="card" style={{ padding: 20 }}>
                <div className="det-rotulo" style={{ marginBottom: 8 }}>{t('Sua chave')}</div>
                {chave === undefined ? <div className="skeleton sk-line" /> : (<>
                    {texto ? (<>
                        <p style={{ margin: 0, fontSize: 14 }}><b>{t('Copie agora: por segurança, a chave não aparece de novo.')}</b></p>
                        <div style={{ marginTop: 14, fontSize: 14, lineHeight: 1.7 }}>
                            <b>{t('Claude no site ou no aplicativo')}</b>
                            <ol style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                                <li>{t('No Claude, abra Personalizar › Conectores e clique em Adicionar › Adicionar conector personalizado.')}</li>
                                <li>{t('Cole o endereço abaixo e continue.')}</li>
                                <li>{t('Em como entrar, escolha chave de API ("API key"), cole a chave e envie como "Authorization: Bearer".')}</li>
                                <li>{t('Se não houver essa opção, escolha "No sign-in", abra "Request headers", selecione "authorization" e cole a chave com a palavra Bearer e um espaço antes.')}</li>
                            </ol>
                        </div>
                        <Copiavel rotulo={t('Endereço')} texto={ENDERECO} />
                        <Copiavel rotulo={t('Chave')} texto={texto} />
                        <Copiavel rotulo={t('Chave com Bearer (para "Request headers")')} texto={`Bearer ${texto}`} />
                        <Copiavel rotulo={t('Claude Code (cole no terminal)')} texto={comandoClaude(texto)} />
                        <Copiavel rotulo={t('Cursor (arquivo .cursor/mcp.json)')} texto={jsonCursor(texto)} />
                    </>) : chave ? (
                        <p style={{ margin: 0, fontSize: 14 }}>{chave.criadaEm ? t('Você tem uma chave ativa, criada em {data}. Perdeu? Crie outra.', { data: dia(chave.criadaEm, lang) }) : t('Você tem uma chave ativa. Perdeu? Crie outra.')}</p>
                    ) : (
                        <p style={{ margin: 0, fontSize: 14 }}>{t('Você ainda não tem uma chave.')}</p>
                    )}
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                        <button className={`btn ${chave ? '' : 'primary'}`} disabled={ocupado} onClick={criar}><i className="ti ti-key" /> {chave ? t('Criar outra chave') : t('Criar minha chave')}</button>
                        {chave && <button className="btn ghost" disabled={ocupado} onClick={cancelar}>{t('Cancelar a chave')}</button>}
                    </div>
                </>)}
            </div>

            <div className="card" style={{ padding: 20, marginTop: 14 }}>
                <div className="det-rotulo" style={{ marginBottom: 8 }}>{t('Antes de conectar')}</div>
                <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 14 }}>
                    <li>{t('Ao criar a chave, você autoriza a IA que conectar a ler o seu currículo, as suas vagas e as suas candidaturas. Esse texto vai para a empresa dessa IA.')}</li>
                    <li>{t('Ela também pode enviar currículo pelo seu Gmail. Pedimos que ela mostre o email e espere a sua aprovação, mas quem segue essa regra é a IA. Deixe o seu programa pedir confirmação antes de usar "enviar_curriculo".')}</li>
                    <li>{t('Confira o currículo adaptado antes de aprovar: a IA pode errar ou inventar.')}</li>
                    <li>{t('Valem o mesmo limite de envios por dia e um currículo por recrutador.')}</li>
                    <li>{t('Não passe a chave para ninguém. Se vazar, cancele aqui.')}</li>
                </ul>
            </div>

            <div className="card" style={{ padding: 20, marginTop: 14 }}>
                <div className="det-rotulo" style={{ marginBottom: 8 }}>{t('Para testar')}</div>
                <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.7 }}>{t('Escreva na sua IA: "Veja as 5 vagas mais compatíveis do New Dev Jobs, adapte meu currículo para a melhor e me mostre o email antes de enviar."')}</p>
            </div>
        </div>
    );
}
