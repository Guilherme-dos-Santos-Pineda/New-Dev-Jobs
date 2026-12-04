import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useT } from '../lib/i18n.jsx';

// "Achou uma vaga no LinkedIn?" (04/12/2026). O servidor lê o post; com email no
// texto, a vaga entra na lista da pessoa em Vagas e o envio é o de sempre. Mora em
// Vagas por link (pedido do dono); onVaga é opcional, para quem mostra a lista.
export default function ColarLink({ onVaga }) {
    const { t } = useT();
    const [url, setUrl] = useState('');
    const [lendo, setLendo] = useState(false);
    const [aviso, setAviso] = useState(null); // { texto, link?, ok? }
    const trava = useRef(false);

    async function ler(e) {
        e.preventDefault();
        if (trava.current || !url.trim()) return;
        trava.current = true;
        setLendo(true);
        setAviso(null);
        try {
            const r = await api.colarLink(url.trim());
            if (r.ok) {
                onVaga?.(r.vaga);
                setUrl('');
                setAviso({ ok: true, vagas: true, texto: t('Pronto: "{titulo}" está no topo da sua lista em Vagas.', { titulo: r.vaga.title || t('Vaga') }) });
            } else {
                setAviso({ texto: t(r.motivo), link: r.url });
            }
        } catch (err) {
            setAviso({ texto: err.message });
        } finally {
            trava.current = false;
            setLendo(false);
        }
    }

    return (
        <form className="card colar-link" onSubmit={ler}>
            <div className="vh-retorno-titulo"><i className="ti ti-clipboard-text" /> {t('Achou uma vaga no LinkedIn?')}</div>
            <div className="muted colar-link-dica">{t('Cole o link do post. Se ele tiver email, a vaga entra na sua lista em Vagas para você enviar o currículo.')}</div>
            <div className="colar-link-linha">
                <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url"
                    placeholder="https://www.linkedin.com/posts/..." aria-label={t('Link da vaga no LinkedIn')} />
                <button className="btn sm" type="submit" disabled={lendo || !url.trim()}>
                    <i className={`ti ${lendo ? 'ti-loader-2 spin' : 'ti-arrow-right'}`} /> {lendo ? t('Lendo...') : t('Ler vaga')}
                </button>
            </div>
            {aviso && (
                <div className={`colar-link-aviso ${aviso.ok ? 'ok' : ''}`}>
                    {aviso.texto}
                    {aviso.vagas && <> <Link to="/app" className="link-sutil">{t('Ver e enviar')}</Link></>}
                    {aviso.link && <> <a href={aviso.link} target="_blank" rel="noopener noreferrer" className="link-sutil">{t('Abrir a vaga')}</a></>}
                </div>
            )}
        </form>
    );
}
