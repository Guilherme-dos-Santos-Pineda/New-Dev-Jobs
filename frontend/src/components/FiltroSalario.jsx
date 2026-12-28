import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useT } from '../lib/i18n.jsx';

/**
 * Salário mínimo e "só vagas com salário divulgado" (28/12/2026). Mostra quantas
 * vagas sobram ANTES de salvar: só ~14% das vagas dizem o salário, e ligar sem
 * saber esvaziaria a lista em silêncio.
 */
export default function FiltroSalario({ min, so, perfil, onMin, onSo }) {
    const { t } = useT();
    const [conta, setConta] = useState(null); // null = contando; { total: null } = não deu

    useEffect(() => {
        let vale = true;
        setConta(null);
        const id = setTimeout(() => {
            api.contarPeloSalario({ min, so, perfil })
                .then((r) => { if (vale) setConta(r); })
                .catch(() => { if (vale) setConta({ total: null }); });
        }, 600);
        return () => { vale = false; clearTimeout(id); };
    }, [min, so, perfil]);

    const filtrando = Number(min) > 0 || so;
    return (
        <div className="field">
            <label htmlFor="salario-min">{t('Salário mínimo por mês (R$)')}</label>
            <input id="salario-min" className="input" type="number" min="0" inputMode="numeric" value={min}
                onChange={(e) => onMin(e.target.value)} placeholder="4000" style={{ maxWidth: 220 }} />
            <div className="hint" style={{ marginTop: 4 }}>
                {t('Tira a vaga que paga menos que isso. Compara só o valor fixo em reais: por hora vira mês, e comissão não conta.')}
            </div>
            <label className="row" style={{ alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 400, marginTop: 10 }}>
                <input type="checkbox" checked={so} onChange={(e) => onSo(e.target.checked)} style={{ marginRight: 8 }} />
                {t('Só vagas com salário divulgado')}
            </label>
            <div className="hint" style={{ marginTop: 4 }}>
                {so ? t('A maioria das vagas não diz o salário. Ligando, você só vê as que dizem.')
                    : t('Vaga que não diz o salário continua aparecendo (a maioria não diz).')}
            </div>
            {conta?.total !== null && (
                <div role="status" style={{ marginTop: 8, fontSize: 13, fontWeight: 600 }}>
                    {!conta ? t('Contando suas vagas...')
                        : filtrando ? t('Com este filtro, ficam {ficam} das suas {total} vagas.', { ficam: conta.ficam, total: conta.total })
                            : t('Das suas {total} vagas de hoje, {n} dizem o salário.', { total: conta.total, n: conta.comSalario })}
                </div>
            )}
        </div>
    );
}
