import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { config } from '../config.js';
import { painelEstilo, salvarEstilo, pedirAjuste, previaEstilo, EstiloError } from '../services/cvEstilo.js';

// Aparência do currículo da IA (só no "Automático + IA"). Lógica em services/cvEstilo.js.
const router = Router();
const ehAdmin = (u) => config.isAdminEmail(u.Email) || u.Role === 'admin';
const erro = (res, e) => {
    if (e instanceof EstiloError) return res.status(e.status).json({ error: e.message });
    console.error(`cv-estilo: ${e.message}`);
    res.status(500).json({ error: 'Não deu certo agora. Tente de novo.' });
};

router.get('/', requireAuth, async (req, res) => {
    try { res.json(await painelEstilo(req.user, ehAdmin(req.user))); } catch (e) { erro(res, e); }
});
router.put('/', requireAuth, async (req, res) => {
    try { res.json(await salvarEstilo(req.user, req.body?.estilo, ehAdmin(req.user))); } catch (e) { erro(res, e); }
});
// Pedido em texto: a IA devolve só ajustes de aparência; nada é salvo aqui.
router.post('/ia', requireAuth, async (req, res) => {
    try { res.json(await pedirAjuste(req.user, { pedido: req.body?.pedido, estilo: req.body?.estilo }, ehAdmin(req.user))); } catch (e) { erro(res, e); }
});
// PDF de prévia com o estilo da tela (ainda não salvo).
router.post('/previa', requireAuth, async (req, res) => {
    try {
        const { buffer, exemplo } = await previaEstilo(req.user, req.body?.estilo, ehAdmin(req.user));
        res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="previa.pdf"', 'X-Cv-Exemplo': exemplo ? '1' : '0', 'Cache-Control': 'no-store' });
        res.send(buffer);
    } catch (e) { erro(res, e); }
});

export default router;
