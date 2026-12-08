import { FREE_SEM_PLANOS_PAGOS } from './planosPagos.js';

// =========================
// Planos e limites (comércio)
// =========================
// Aplicado na API (gate de envio manual) e no worker (teto diário).
// Preços/recursos alinhados com a landing (pages/index.html).
//
// REGRA: só entra em `features` o que EXISTE no código.
// O Pro anunciava "tracking de abertura", "multi-contas" e "agendamento
// automático". Nenhum dos três tinha uma linha de implementação: eram string
// aqui e <li> na landing. Vender recurso inexistente não é problema de
// conversão, é estorno e reclamação. Antes de acrescentar um item nesta lista,
// aponte a função que o entrega.
//
// O que de fato separa os planos hoje é VOLUME (dailyLimit) e a seleção manual
// ampla (allowManual). `priority` não ordena nada ainda: fica aqui porque a API
// já o expõe, mas não vire feature de venda enquanto a fila não o usar.

// O grátis é o mesmo com a venda aberta ou não: 20 por dia e escolha vaga a vaga.
// Decisão do dono: o plano pago vende o envio sozinho, não tira nada de quem não paga.
const FREE = {
    label: 'Free', priority: 0, price: 0, popular: false,
    ...FREE_SEM_PLANOS_PAGOS,
    period: 'grátis', desc: 'Tudo o que a ferramenta faz, com um clique seu em cada envio.',
    features: [`${FREE_SEM_PLANOS_PAGOS.dailyLimit} envios por dia`, 'você escolhe vaga a vaga', 'envio pelo seu Gmail', 'sem cartão de crédito'],
};

export const PLANS = {
    free: FREE,
    // O id continua 'starter' para não mexer na cobrança nem na env do preço.
    starter: {
        label: 'Automático', dailyLimit: 50, allowManual: true, autoSend: true, priority: 5,
        price: 10, period: 'pagamento único · 30 dias', popular: true,
        desc: 'Você para de entrar todo dia para mandar currículo: a gente manda por você.',
        features: ['seu currículo sai sozinho todo dia às 9h, sem você entrar', 'até 50 envios por dia, em vez de 20', 'um robô que busca vagas novas todo dia pelo seu perfil', 'a IA no currículo junto, enquanto o plano valer', 'dois perfis, cada um com o seu currículo e os seus filtros', 'vagas do seu perfil, as da semana primeiro', 'sai do seu Gmail, com o seu nome', 'manda de novo ao mesmo recrutador em 15 dias, em vez de 30', 'liga e desliga quando quiser'],
    },
    // "Automático + IA" (decisão do dono, 08/12/2026): R$ 100, 100 por dia, e a IA
    // escreve em cada email um parágrafo sobre a vaga (services/emailIa.js, `emailIa`).
    // O volume depende da oferta (a pessoa típica tem de 0 a 120 vagas no estoque):
    // por isso "até 100, conforme as vagas do seu perfil", nunca "100 por dia".
    iaplus: {
        label: 'Automático + IA', dailyLimit: 100, allowManual: true, autoSend: true, emailIa: true, priority: 7,
        price: 100, period: 'pagamento único · 30 dias', popular: false,
        desc: 'A IA lê cada vaga e ajusta o seu email a ela, sem inventar nada.',
        features: ['a IA lê cada vaga e escreve no seu email um parágrafo ligando a sua experiência ao que ela pede', 'só com o que está no seu currículo: número que não está nele não entra', 'um currículo para cada tipo de vaga, feito pela IA e aprovado por você', 'até 100 envios por dia, conforme as vagas do seu perfil', 'tudo do Automático: envio sozinho às 9h, robô de vagas e dois perfis'],
    },
    // A IA no currículo NÃO é um Plan: é um plano à parte (R$ 5, iaLogic.js) que
    // soma com este. Quem compra o Automático ganha a IA junto (grantOneTime).
    pro: {
        // Fora de venda: fica para quem já tem (concessão), que não perde nada.
        label: 'Pro', dailyLimit: 200, allowManual: true, autoSend: true, aVenda: false, priority: 10,
        price: 189, period: 'pagamento único · 30 dias', popular: false,
        desc: 'Para quem quer dominar o mercado: alto volume e recursos avançados.',
        features: ['200 candidaturas por dia', 'tudo do starter', 'suporte prioritário'],
    },
};

// O dia da cota é em UTC (`current_date` no banco), então ela zera às 21h de
// Brasília. Relato de 10/11/2026: as mensagens diziam "tente amanhã ou faça
// upgrade", e quem já tinha pago lia como erro do Gmail ("limite de email excedido").
export function avisoDoLimite(n) {
    return `Você já usou ${n ? `os ${n} envios` : 'os envios'} de hoje. A contagem zera às 21h, horário de Brasília.`;
}

export function planOf(name) {
    return PLANS[name] || PLANS.free;
}
