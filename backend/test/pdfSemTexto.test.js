import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { pdfTemTexto } from '../services/pdfText.js';

async function pdf(desenha) {
    const doc = await PDFDocument.create();
    await desenha(doc.addPage(), await doc.embedFont(StandardFonts.Helvetica));
    return Buffer.from(await doc.save());
}

test('PDF com texto passa', async () => {
    const b = await pdf((p, font) => { for (let i = 0; i < 10; i++) p.drawText('Desenvolvedora back-end com Node e SQL', { x: 40, y: 700 - i * 20, size: 11, font }); });
    assert.equal(await pdfTemTexto(b), true);
});

test('PDF só com desenho (Microsoft Print to PDF) ou arquivo quebrado não passa', async () => {
    const b = await pdf((p) => { for (let i = 0; i < 300; i++) p.drawSvgPath('M 0 0 L 5 8 L 9 0 Z', { x: 40 + (i % 50) * 10, y: 700 - Math.floor(i / 50) * 14 }); });
    assert.equal(await pdfTemTexto(b), false);
    assert.equal(await pdfTemTexto(Buffer.from('não é pdf')), false);
});
