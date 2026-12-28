import { useT } from '../lib/i18n.jsx';

/** O PDF anexado não tem texto (letras viraram desenho). Aparece logo depois do envio do arquivo. */
export default function PdfSemTexto() {
    const { t } = useT();
    return (
        <div className="notice warn" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
            <i className="ti ti-alert-triangle" />
            <span>
                <b>{t('Seu PDF foi salvo, mas ele não tem texto.')}</b>{' '}
                {t('As letras viraram imagem. A nossa IA tenta ler mesmo assim, mas o sistema de triagem do recrutador pode não conseguir. Abra o arquivo original (Word, Google Docs ou Canva), use "Baixar" ou "Salvar como PDF" em vez de "Imprimir em PDF" e anexe de novo.')}
            </span>
        </div>
    );
}
