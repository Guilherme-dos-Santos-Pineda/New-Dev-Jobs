import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { textoDoCurriculo } from '../services/lerCv.js';

async function pdf({ texto = false, paginas = 1 } = {}) {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let n = 0; n < paginas; n++) {
        const p = doc.addPage();
        if (texto) for (let i = 0; i < 10; i++) p.drawText('Desenvolvedora back-end com Node e SQL', { x: 40, y: 700 - i * 20, size: 11, font });
        else p.drawSvgPath('M 0 0 L 5 8 L 9 0 Z', { x: 40, y: 700 });
    }
    return Buffer.from(await doc.save());
}
const LIDO = 'Fulana de Tal, analista. '.repeat(20);
const contar = (resposta) => {
    const f = async () => { f.n += 1; if (resposta instanceof Error) throw resposta; return resposta; };
    f.n = 0;
    return f;
};

test('PDF com texto nunca vai para a IA', async () => {
    const ia = contar(LIDO);
    assert.match(await textoDoCurriculo(await pdf({ texto: true }), 'a', { transcrever: ia }), /Node e SQL/);
    assert.equal(ia.n, 0);
});

test('PDF em imagem é lido pela IA uma vez só, mesmo com pedidos juntos', async () => {
    const ia = contar(LIDO); const b = await pdf();
    const [x, y] = await Promise.all([textoDoCurriculo(b, 'b', { transcrever: ia }), textoDoCurriculo(b, 'b', { transcrever: ia })]);
    assert.equal(x, LIDO.trim()); assert.equal(y, x);
    await textoDoCurriculo(b, 'b', { transcrever: ia });
    assert.equal(ia.n, 1);
});

test('falha ou "ILEGIVEL" devolve vazio, e para de tentar depois de 3 vezes no dia', async () => {
    const b = await pdf();
    const erro = contar(new Error('caiu'));
    for (let i = 0; i < 5; i++) assert.equal(await textoDoCurriculo(b, 'c', { transcrever: erro }), '');
    assert.equal(erro.n, 3);
    assert.equal(await textoDoCurriculo(b, 'd', { transcrever: contar('ILEGIVEL') }), '');
});

test('documento longo demais não vai para a IA', async () => {
    const ia = contar(LIDO);
    assert.equal(await textoDoCurriculo(await pdf({ paginas: 9 }), 'e', { transcrever: ia }), '');
    assert.equal(ia.n, 0);
});
