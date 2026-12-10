import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useT } from '../lib/i18n.jsx';
import { CabecalhoIA } from './Curriculo.jsx';

// Aparência do currículo da IA (só no "Automático + IA", 09/12/2026).
// Fonte, tamanho, layout, cor, espaçamento e ordem das seções, com prévia em PDF.
// "Peça à IA" devolve só ajustes da lista (backend/services/cvEstiloLogic.js): a
// resposta da IA nunca aparece aqui, só o que mudou, montado pelo servidor.

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// pdf.js só nesta tela (chunk à parte): o celular não mostra PDF dentro da página,
// então a prévia é desenhada em imagem, igual no computador e no celular. Build
// "legacy" para o Safari do iPhone mais antigo.
let pdfjsCarregando = null;
function carregarPdfjs() {
    pdfjsCarregando ||= Promise.all([
        import('pdfjs-dist/legacy/build/pdf.min.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker'),
    ]).then(([pdfjs, Worker]) => {
        pdfjs.GlobalWorkerOptions.workerPort = new Worker.default();
        return pdfjs;
    }).catch((e) => { pdfjsCarregando = null; throw e; });
    return pdfjsCarregando;
}

/** As páginas do PDF em imagem, na largura do quadro. */
function PaginasPdf({ blob, onFalha }) {
    const caixa = useRef(null);
    useEffect(() => {
        if (!blob) return undefined;
        let cancelado = false;
        (async () => {
            const pdfjs = await carregarPdfjs();
            const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
            try {
                const largura = caixa.current?.clientWidth || 600;
                const nitidez = Math.min(2, window.devicePixelRatio || 1);
                const telas = [];
                for (let i = 1; i <= doc.numPages; i++) {
                    const pagina = await doc.getPage(i);
                    const base = pagina.getViewport({ scale: 1 });
                    const vista = pagina.getViewport({ scale: (largura / base.width) * nitidez });
                    const tela = document.createElement('canvas');
                    tela.width = vista.width; tela.height = vista.height;
                    tela.className = 'ap-pagina';
                    await pagina.render({ canvasContext: tela.getContext('2d'), viewport: vista }).promise;
                    if (cancelado) return;
                    telas.push(tela);
                }
                if (!cancelado && caixa.current) caixa.current.replaceChildren(...telas);
            } finally {
                doc.destroy();
            }
        })().catch(() => { if (!cancelado) onFalha?.(); });
        return () => { cancelado = true; };
    }, [blob, onFalha]);
    return <div className="ap-paginas" ref={caixa} />;
}

export default function AparenciaCurriculo() {
    const { t } = useT();
    const [dados, setDados] = useState(null);
    const [erro, setErro] = useState('');
    const [estilo, setEstilo] = useState(null);
    const [salvo, setSalvo] = useState(null);
    const [previa, setPrevia] = useState({ url: '', blob: null, exemplo: false, carregando: false });
    const [previaAberta, setPreviaAberta] = useState(false);
    const [semImagem, setSemImagem] = useState(false);
    const [pedido, setPedido] = useState('');
    const [ia, setIa] = useState({ enviando: false, resposta: null, erro: '' });
    const [aviso, setAviso] = useState('');
    const [salvando, setSalvando] = useState(false);
    const trava = useRef(false);
    const marcarSemImagem = useCallback(() => setSemImagem(true), []);
    const urlAtual = useRef('');

    useEffect(() => {
        api.estiloCv().then((d) => {
            setDados(d);
            if (d.disponivel) { setEstilo(d.estilo); setSalvo(d.estilo); }
        }).catch((e) => setErro(e.message));
    }, []);

    // Prévia refeita meio segundo depois da última mudança.
    useEffect(() => {
        if (!estilo) return undefined;
        let vivo = true;
        setPrevia((p) => ({ ...p, carregando: true }));
        const timer = setTimeout(async () => {
            try {
                const { blob, exemplo } = await api.previaEstiloCv(estilo);
                if (!vivo) return;
                const url = URL.createObjectURL(blob);
                if (urlAtual.current) URL.revokeObjectURL(urlAtual.current);
                urlAtual.current = url;
                setPrevia({ url, blob, exemplo, carregando: false });
            } catch {
                if (vivo) setPrevia((p) => ({ ...p, carregando: false }));
            }
        }, 300);
        return () => { vivo = false; clearTimeout(timer); };
    }, [estilo]);
    useEffect(() => () => { if (urlAtual.current) URL.revokeObjectURL(urlAtual.current); }, []);

    if (erro) return <div className="page"><CabecalhoIA versoes /><div className="card"><p className="muted">{erro}</p></div></div>;
    if (!dados) return <div className="page"><CabecalhoIA versoes /><div className="card"><p className="muted">{t('Carregando…')}</p></div></div>;

    if (!dados.disponivel) {
        return (
            <div className="page">
                <CabecalhoIA versoes />
                <div className="card ap-bloqueado">
                    <i className="ti ti-lock" />
                    <div>
                        <h3>{t('Deixe o currículo da IA com a sua cara')}</h3>
                        <p className="muted">{t('Fonte, tamanho, cor, layout e ordem das seções, ou peça o ajuste em palavras para a IA. Faz parte do plano Automático + IA.')}</p>
                        <Link to="/app/assinatura" className="btn primary sm">{t('Ver o plano')}</Link>
                    </div>
                </div>
            </div>
        );
    }

    const { opcoes, padrao } = dados;
    const mudar = (campo, valor) => { setAviso(''); setEstilo((e) => ({ ...e, [campo]: valor })); };
    const mover = (id, passo) => {
        const ordem = [...estilo.ordem];
        const i = ordem.indexOf(id), j = i + passo;
        if (i < 0 || j < 0 || j >= ordem.length) return;
        [ordem[i], ordem[j]] = [ordem[j], ordem[i]];
        mudar('ordem', ordem);
    };
    const alternar = (id) => mudar('ocultas', estilo.ocultas.includes(id) ? estilo.ocultas.filter((s) => s !== id) : [...estilo.ocultas, id]);

    const salvar = async () => {
        if (trava.current) return;
        trava.current = true; setSalvando(true);
        try {
            const r = await api.salvarEstiloCv(estilo);
            setEstilo(r.estilo); setSalvo(r.estilo);
            setAviso(t('Salvo. Os próximos currículos da IA já saem assim.'));
        } catch (e) { setAviso(e.message); } finally { trava.current = false; setSalvando(false); }
    };

    const pedir = async (texto = pedido) => {
        if (ia.enviando || texto.trim().length < 3) return;
        setIa({ enviando: true, resposta: null, erro: '' });
        try {
            const r = await api.pedirEstiloCv(texto.trim(), estilo);
            setDados((d) => ({ ...d, pedidos: r.pedidos }));
            if (r.entendeu) { setEstilo(r.estilo); setPedido(''); }
            setIa({ enviando: false, resposta: r, erro: '' });
        } catch (e) { setIa({ enviando: false, resposta: null, erro: e.message }); }
    };

    const restam = Math.max(0, dados.pedidos.limite - dados.pedidos.usados);
    const mudou = !igual(estilo, salvo);
    const nomeSecao = Object.fromEntries(opcoes.secoes.map((s) => [s.id, s]));

    return (
        <div className="page">
            <CabecalhoIA versoes />
            <p className="muted ia-explica">{t('Vale para os currículos que a IA monta e manda nos seus envios: o sob medida das vagas do dia e as versões por tipo de vaga. O texto não muda aqui, só a aparência.')}</p>

            <div className="ap-grade">
                <div className="ap-controles">
                    <div className="card">
                        <h3 className="ap-titulo"><i className="ti ti-sparkles" /> {t('Peça à IA')}</h3>
                        <div className="ap-pedido">
                            <input className="input" value={pedido} maxLength={300} disabled={!restam || !dados.iaLigada}
                                placeholder={t('Ex.: mais compacto, em azul, com fonte com serifa')}
                                onChange={(e) => setPedido(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') pedir(); }} />
                            <button type="button" className="btn primary sm" onClick={() => pedir()} disabled={ia.enviando || !restam || pedido.trim().length < 3}>
                                {ia.enviando ? t('Ajustando…') : t('Ajustar')}
                            </button>
                        </div>
                        <div className="chips ap-exemplos">
                            {[t('Mais compacto, para caber em menos páginas'), t('Fonte com serifa e um pouco maior'), t('Layout moderno em azul'), t('Experiência antes das habilidades')].map((ex) => (
                                <button key={ex} type="button" className="chip toggle" disabled={ia.enviando || !restam} onClick={() => pedir(ex)}>{ex}</button>
                            ))}
                        </div>
                        <p className="hint ap-hint">{restam ? t('{n} de {total} pedidos hoje. Só conta quando a IA entende.', { n: restam, total: dados.pedidos.limite }) : t('Os pedidos de hoje acabaram. Os ajustes abaixo continuam liberados.')}</p>
                        {ia.erro && <div className="why warn"><i className="ti ti-alert-triangle" />{ia.erro}</div>}
                        {ia.resposta && !ia.resposta.entendeu && (
                            <div className="why warn"><i className="ti ti-help-circle" />{t('Não entendi. Peça mudanças de aparência: fonte, tamanho, cor, layout, espaçamento ou ordem das seções. Esse pedido não foi contado.')}</div>
                        )}
                        {ia.resposta?.entendeu && (
                            <div className="why ok"><i className="ti ti-circle-check" />
                                <span>{t('Pronto, veja na prévia e salve se gostar:')} {ia.resposta.mudancas.join(' · ')}</span>
                            </div>
                        )}
                    </div>

                    <div className="card">
                        <h3 className="ap-titulo">{t('Layout')}</h3>
                        <div className="ap-layouts">
                            {opcoes.layouts.map((l) => (
                                <button key={l.id} type="button" className={`ap-layout ${estilo.layout === l.id ? 'on' : ''}`} onClick={() => mudar('layout', l.id)}>
                                    <b>{t(l.nome)}</b><small>{t(l.desc)}</small>
                                </button>
                            ))}
                        </div>

                        <div className="field ap-campo">
                            <label htmlFor="ap-fonte">{t('Fonte')}</label>
                            <select id="ap-fonte" className="select" value={estilo.fonte} onChange={(e) => mudar('fonte', e.target.value)}>
                                {opcoes.fontes.map((f) => <option key={f.id} value={f.id}>{t(f.nome)}</option>)}
                            </select>
                        </div>

                        <div className="field ap-campo">
                            <label htmlFor="ap-tam">{t('Tamanho do texto')}: <b>{String(estilo.tamanho).replace('.', ',')}</b></label>
                            <input id="ap-tam" type="range" className="perfis-cota" min={opcoes.tamanho.min} max={opcoes.tamanho.max} step={opcoes.tamanho.passo}
                                value={estilo.tamanho} onChange={(e) => mudar('tamanho', Number(e.target.value))} />
                            <div className="perfis-cota-legenda"><span>{t('Menor')}</span><span>{t('Maior')}</span></div>
                        </div>

                        <div className="field ap-campo">
                            <label>{t('Cor de destaque')}</label>
                            <div className="ap-cores">
                                {opcoes.cores.map((c) => (
                                    <button key={c.id} type="button" title={t(c.nome)} aria-label={t(c.nome)} className={`ap-cor ${estilo.cor === c.id ? 'on' : ''}`}
                                        style={{ background: c.hex }} onClick={() => mudar('cor', c.id)} />
                                ))}
                            </div>
                        </div>

                        <div className="field ap-campo">
                            <label>{t('Espaçamento')}</label>
                            <div className="segmented">
                                {opcoes.espacamentos.map((s) => (
                                    <button key={s.id} type="button" className={estilo.espacamento === s.id ? 'active' : ''} onClick={() => mudar('espacamento', s.id)}>{t(s.nome)}</button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="card">
                        <h3 className="ap-titulo">{t('Seções e ordem')}</h3>
                        <ul className="ap-secoes">
                            {estilo.ordem.map((id, i) => {
                                const s = nomeSecao[id];
                                const oculta = estilo.ocultas.includes(id);
                                return (
                                    <li key={id} className={oculta ? 'oculta' : ''}>
                                        <label>
                                            <input type="checkbox" checked={!oculta} disabled={s.fixa} onChange={() => alternar(id)} />
                                            {t(s.nome)}
                                        </label>
                                        <span>
                                            <button type="button" className="btn ghost sm" aria-label={t('Subir')} disabled={i === 0} onClick={() => mover(id, -1)}><i className="ti ti-arrow-up" /></button>
                                            <button type="button" className="btn ghost sm" aria-label={t('Descer')} disabled={i === estilo.ordem.length - 1} onClick={() => mover(id, 1)}><i className="ti ti-arrow-down" /></button>
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                        <p className="hint ap-hint">{t('Seção sem conteúdo no seu currículo não aparece, mesmo marcada.')}</p>
                    </div>

                    <div className="ap-acoes">
                        <button type="button" className="btn primary" disabled={!mudou || salvando} onClick={salvar}>{salvando ? t('Salvando…') : t('Salvar aparência')}</button>
                        {mudou && <button type="button" className="btn ghost sm" onClick={() => { setEstilo(salvo); setIa({ enviando: false, resposta: null, erro: '' }); }}>{t('Desfazer')}</button>}
                        {!igual(estilo, padrao) && <button type="button" className="btn ghost sm" onClick={() => { setAviso(''); setEstilo(padrao); }}>{t('Voltar ao padrão')}</button>}
                    </div>
                    {aviso && <div className="why ok"><i className="ti ti-circle-check" />{aviso}</div>}
                </div>

                <div className={`card ap-previa ${previaAberta ? 'aberta' : ''}`}>
                    <div className="ap-previa-topo">
                        <b>{t('Prévia')}</b>
                        <span className="muted">{previa.carregando ? t('Atualizando…') : previa.exemplo ? t('Currículo de exemplo: você ainda não tem um currículo da IA') : t('Seu currículo mais recente da IA')}</span>
                        {previa.url && <a className="btn ghost sm" href={previa.url} target="_blank" rel="noreferrer"><i className="ti ti-external-link" /> {t('Abrir')}</a>}
                        <button type="button" className="btn ghost sm ap-fechar" aria-label={t('Fechar')} onClick={() => setPreviaAberta(false)}><i className="ti ti-x" /></button>
                    </div>
                    {!previa.url && <p className="muted">{t('Montando a prévia…')}</p>}
                    {previa.url && !semImagem && <PaginasPdf blob={previa.blob} onFalha={marcarSemImagem} />}
                    {previa.url && semImagem && <iframe className="ap-pdf" title={t('Prévia do currículo')} src={`${previa.url}#toolbar=0&navpanes=0`} />}
                </div>
            </div>

            {/* Celular: a prévia abre em tela cheia, e o salvar fica sempre à mão. */}
            <div className="ap-barra">
                <button type="button" className="btn sm" onClick={() => setPreviaAberta(true)}>
                    <i className="ti ti-eye" /> {previa.carregando ? t('Atualizando…') : t('Ver prévia')}
                </button>
                <button type="button" className="btn primary sm" disabled={!mudou || salvando} onClick={salvar}>{salvando ? t('Salvando…') : t('Salvar')}</button>
            </div>
        </div>
    );
}
