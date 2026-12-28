import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { invalidateCache } from '../lib/useCachedResource.js';
import { useT } from '../lib/i18n.jsx';
import { useToast } from './Toast.jsx';

// "Só vagas de até 90 dias" (backend/services/ampliarPerfil.js, 28/12/2026): aparece
// em Enviadas quando a pessoa avisa que voltou o email de um post antigo. Mostra
// quantas vagas sobram antes de ligar. "Agora não" cala 7 dias, só neste aparelho:
// quem avisa vinte emails no dia não pode ler a mesma pergunta vinte vezes.
const CHAVE = 'ofertaSoRecentesAte';
const calado = () => { try { return Number(localStorage.getItem(CHAVE) || 0) > Date.now(); } catch { return false; } };

export default function OfertaSoRecentes({ meses, perfilId }) {
    const { t } = useT();
    const toast = useToast();
    const [d, setD] = useState(null);
    const [oculto, setOculto] = useState(calado);
    const [ligado, setLigado] = useState(false);
    const [ocupado, setOcupado] = useState(false);
    const trava = useRef(false);

    useEffect(() => {
        if (!oculto) api.ofertaSoRecentes(perfilId).then(setD).catch(() => {});
    }, [oculto, perfilId]);

    if (ligado) return <span className="det-problema-ok"><i className="ti ti-check" /> {t('Pronto: você só recebe vagas de até 90 dias. Para desfazer, mude "Vagas recentes" em Meu perfil, Mais opções, Filtros avançados.')}</span>;
    if (oculto || !d?.oferecer) return null;

    async function ligar() {
        if (trava.current) return;
        trava.current = true;
        setOcupado(true);
        try {
            const r = await api.ligarSoRecentes(perfilId);
            // O perfil guardado na tela tinha o filtro antigo: salvar por cima desfaria.
            invalidateCache('profile');
            if (r.ligado) setLigado(true); else setD(null);
        } catch (e) { toast.show(e.message, 'error'); } finally { setOcupado(false); trava.current = false; }
    }
    function agoraNao() {
        try { localStorage.setItem(CHAVE, String(Date.now() + 7 * 86400000)); } catch { /* sem armazenamento: some só nesta visita */ }
        setOculto(true);
    }

    return (
        <div className="det-problema-pergunta">
            <span>{t('Esse post tinha {n} meses, e em post antigo o email volta mais. Quer receber só vagas de até 90 dias? Sua lista passa de {hoje} para {ficam} vagas.', { n: meses, hoje: d.hoje, ficam: d.ficam })}</span>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="btn sm primary" disabled={ocupado} onClick={ligar}>{t('Só vagas de até 90 dias')}</button>
                <button className="btn sm ghost" onClick={agoraNao}>{t('Agora não')}</button>
            </div>
        </div>
    );
}
