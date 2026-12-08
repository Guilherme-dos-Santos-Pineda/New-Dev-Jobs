import { useT } from '../lib/i18n.jsx';

// =========================
// Troca entre o perfil principal e o segundo perfil (plano pago, 08/12/2026)
// =========================
// Quem tem um perfil só não vê nada: o seletor só aparece com o segundo criado,
// ou, em Meu perfil (onCriar), para quem pode criar. Mesmo componente em Vagas e
// em Meu perfil, para os nomes e a ordem serem os mesmos nas duas telas.
export default function PerfisSeletor({ dados, ativo, onTrocar, onCriar, criando = false, soAtivos = false }) {
    const { t } = useT();
    if (!dados?.disponivel) return null;
    const extra = soAtivos && !dados.extra?.ativo ? null : dados.extra;
    const podeCriar = !dados.extra && dados.max >= 2 && !!onCriar;
    if (!extra && !podeCriar) return null;
    return (
        <div className="perfis-seletor">
            <div className="segmented">
                <button type="button" className={!ativo ? 'active' : ''} onClick={() => onTrocar(null)}>
                    <i className="ti ti-user" /> {dados.principal?.nome || t('Perfil principal')}
                </button>
                {extra && (
                    <button type="button" className={String(ativo) === String(extra.id) ? 'active' : ''} onClick={() => onTrocar(extra.id)}>
                        <i className="ti ti-user-plus" /> {extra.nome}{!extra.ativo ? ` (${t('pausado')})` : ''}
                    </button>
                )}
                {podeCriar && (
                    <button type="button" disabled={criando} onClick={onCriar}>
                        <i className={`ti ${criando ? 'ti-loader-2 spin' : 'ti-plus'}`} /> {t('Segundo perfil')}
                    </button>
                )}
            </div>
        </div>
    );
}
