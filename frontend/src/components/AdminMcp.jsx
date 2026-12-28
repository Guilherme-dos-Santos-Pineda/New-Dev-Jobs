import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import { haQuanto } from '../lib/tempo.js';

// =========================
// Admin › Teste do MCP (backend/services/apiChave.js)
// =========================
// Responde "quem está testando, e está usando?". O admin convida pelo email da conta;
// a chave quem cria é a pessoa, e ninguém mais vê.
export default function AdminMcp() {
    const toast = useToast();
    const [d, setD] = useState(null);
    const [email, setEmail] = useState('');
    const [ocupado, setOcupado] = useState(false);
    const trava = useRef(false);
    useEffect(() => { api.adminMcp().then(setD).catch((e) => { toast.show(e.message, 'error'); setD({ erro: true }); }); }, []);

    async function fazer(acao, aviso) {
        if (trava.current) return;
        trava.current = true;
        setOcupado(true);
        try { setD(await acao()); toast.show(aviso, 'success'); return; } catch (e) { toast.show(e.message, 'error'); } finally { trava.current = false; setOcupado(false); }
    }
    async function convidar(e) {
        e.preventDefault();
        if (!email.trim()) return;
        await fazer(async () => { const r = await api.adminMcpConvidar(email.trim()); setEmail(''); return r; }, 'Convidado: o item "Conectar minha IA" aparece no menu do nome dessa pessoa.');
    }

    if (!d) return <div className="card" style={{ padding: 18 }}><div className="skeleton sk-line" /></div>;
    if (d.erro) return <div className="card empty" style={{ padding: 24 }}><i className="ti ti-alert-triangle" /><div>Não deu para carregar.</div></div>;
    const convidados = d.pessoas.filter((p) => p.convidadoEm);
    const comChave = convidados.filter((p) => p.chave).length;

    return (<>
        <div className="card" style={{ padding: 16, marginBottom: 14 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>{convidados.length} de {d.max} convidados, {comChave} com chave criada, {convidados.reduce((n, p) => n + (p.uso?.envios || 0), 0)} currículo(s) enviados pela IA.</div>
            <form className="row" style={{ gap: 8, flexWrap: 'wrap' }} onSubmit={convidar}>
                <input className="input" type="email" style={{ flex: '1 1 220px' }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email da conta no New Dev Jobs" aria-label="Email da conta no New Dev Jobs" />
                <button className="btn primary" disabled={ocupado || !email.trim()}><i className="ti ti-user-plus" /> Convidar</button>
            </form>
        </div>
        {d.pessoas.length > 0 && (
            <div className="card lista-card">
                {d.pessoas.map((p) => (
                    <div key={p.id} className="row" style={{ padding: '10px 16px', gap: 10, borderBottom: '1px solid var(--color-border-light)', fontSize: 13, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ flex: 1, minWidth: 200 }}><strong>{p.nome || p.email}</strong> <span className="muted">{p.email}{p.uso?.ultimoUso ? ` · usou ${haQuanto(p.uso.ultimoUso)}` : ''}</span></span>
                        {!p.gmail && <span className="badge warn">sem Gmail</span>}
                        <span className={`badge ${p.chave ? 'ok' : ''}`}>{p.chave ? 'chave ativa' : 'sem chave'}</span>
                        {p.uso && <span className="badge">{p.uso.chamadas} chamadas, {p.uso.envios} envios</span>}
                        {p.convidadoEm ? (
                            <button className="btn ghost sm" disabled={ocupado} onClick={() => {
                                if (window.confirm(`Tirar ${p.email} do teste? A chave para na hora.`)) fazer(() => api.adminMcpTirar(p.id), 'Fora do teste.');
                            }}>Tirar</button>
                        ) : <span className="badge info">{p.admin ? 'admin' : 'fora do teste'}</span>}
                    </div>
                ))}
            </div>
        )}
    </>);
}
