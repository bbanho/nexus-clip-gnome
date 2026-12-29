// PURE RPN binary operators for combine-back ([a] ⊕(op) [b]).
//
// No gi:// imports and no I/O: exercised by `node --test`.

export const RPN_OPS = [
    {
        id: 'prompt',
        key: 'p',
        label: 'Prompt(A) em B',
        prompt: '',
    },
    {
        id: 'diff',
        key: 'd',
        label: 'Diff A ↔ B',
        prompt: 'Compare A e B e liste apenas as diferenças objetivas em português.',
    },
    {
        id: 'merge',
        key: 'm',
        label: 'Fundir A + B',
        prompt: 'Funda A e B em um único texto coerente sem perder informações.',
    },
    {
        id: 'schema',
        key: 's',
        label: 'Schema(A) em B',
        prompt: 'Estruture o conteúdo de B seguindo exatamente o schema/formato definido em A.',
    },
    {
        id: 'glossary',
        key: 'g',
        label: 'Glossário(A) em B',
        prompt: 'Traduza/reescreva B aplicando estritamente os termos e convenções de A.',
    },
];

export function findRpnOp(idOrKey) {
    const needle = String(idOrKey ?? '').trim().toLowerCase();
    if (!needle)
        return null;
    return RPN_OPS.find(op => op.id === needle || op.key === needle) ?? null;
}

export function cycleRpnOp(currentId, delta = 1) {
    const index = RPN_OPS.findIndex(op => op.id === currentId);
    const base = index === -1 ? 0 : index;
    const next = (base + delta + RPN_OPS.length) % RPN_OPS.length;
    return RPN_OPS[next];
}

function slotContent(slot) {
    if (!slot)
        return '';
    return String(slot.enriched || slot.raw || '').trim();
}

export function composeOpPayload(opId, slotA, slotB) {
    const op = findRpnOp(opId) ?? RPN_OPS[0];
    const a = slotContent(slotA);
    const b = slotContent(slotB);

    if (op.id === 'prompt') {
        return {
            op,
            prompt: a,
            input: b,
        };
    }

    return {
        op,
        prompt: op.prompt,
        input: `--- A ---\n${a}\n\n--- B ---\n${b}`,
    };
}
