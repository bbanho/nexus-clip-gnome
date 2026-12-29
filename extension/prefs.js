import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';

import {
    MAX_SHORTCUTS,
    MODES,
    canonicalAccel,
    defaultShortcuts,
    makeId,
    modeLabel,
    needsPrompt,
    validateShortcuts,
} from './lib/shortcuts.js';
import { loadShortcuts, saveShortcuts } from './lib/config.js';
import { PROMPT_TEMPLATES } from './lib/prompts.js';
import { normalizeCommandAccel } from './lib/command-keys.js';
import {
    NOTIFY_LEVELS,
    NOTIFY_LEVEL_LABELS,
    normalizeNotifyLevel,
} from './lib/notify-policy.js';
import { fetchGatewayModels, probeGatewayHealth } from './lib/v1client.js';
import * as store from './lib/store.js';

const MOD_MASK =
    Gdk.ModifierType.SHIFT_MASK |
    Gdk.ModifierType.CONTROL_MASK |
    Gdk.ModifierType.ALT_MASK |
    Gdk.ModifierType.SUPER_MASK |
    Gdk.ModifierType.HYPER_MASK |
    Gdk.ModifierType.META_MASK;

const MODIFIER_KEYS = new Set([
    Gdk.KEY_Shift_L,
    Gdk.KEY_Shift_R,
    Gdk.KEY_Control_L,
    Gdk.KEY_Control_R,
    Gdk.KEY_Alt_L,
    Gdk.KEY_Alt_R,
    Gdk.KEY_Super_L,
    Gdk.KEY_Super_R,
    Gdk.KEY_Meta_L,
    Gdk.KEY_Meta_R,
    Gdk.KEY_Hyper_L,
    Gdk.KEY_Hyper_R,
    Gdk.KEY_Caps_Lock,
    Gdk.KEY_Num_Lock,
    Gdk.KEY_ISO_Level3_Shift,
]);

function preview(text, length = 120) {
    const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
    return flat.length > length ? flat.slice(0, length - 1) + '…' : flat;
}

export default class NexusClipPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        this._window = window;
        this._settings = this.getSettings();
        this._shortcuts = loadShortcuts(this._settings);
        this._saveSourceId = 0;
        this._mountedRows = [];

        const page = new Adw.PreferencesPage();
        window.add(page);

        this._buildApiGroup(page);
        this._buildShortcutsGroup(page);
        this._buildFeedbackGroup(page);
        this._buildStackGroup(page);
        this._buildHelpGroup(page);

        window.connect('close-request', () => {
            this._flushSave();
            return false;
        });
    }

    // ------------------------------------------------------------------
    // API
    // ------------------------------------------------------------------

    _buildApiGroup(page) {
        const group = new Adw.PreferencesGroup({ title: 'API' });
        page.add(group);

        const endpointRow = new Adw.EntryRow({
            title: 'Endpoint',
            text: this._settings.get_string('api-endpoint'),
        });
        group.add(endpointRow);
        endpointRow.connect('notify::text', row => {
            this._settings.set_string('api-endpoint', row.get_text());
        });

        const modelRow = new Adw.EntryRow({
            title: 'Modelo',
            text: this._settings.get_string('model-name'),
        });
        group.add(modelRow);
        modelRow.connect('notify::text', row => {
            this._settings.set_string('model-name', row.get_text());
        });

        const apiKeyRow = new Adw.PasswordEntryRow({
            title: 'API key',
            text: this._settings.get_string('api-key'),
        });
        group.add(apiKeyRow);
        apiKeyRow.connect('notify::text', row => {
            this._settings.set_string('api-key', row.get_text());
        });

        const streamRow = new Adw.SwitchRow({
            title: 'Streaming (SSE)',
            subtitle: 'Mostra a resposta ao vivo; requer suporte do gateway',
        });
        this._settings.bind('stream', streamRow, 'active', 0);
        group.add(streamRow);

        const localCacheRow = new Adw.SwitchRow({
            title: 'Cache local na sessão',
            subtitle: 'Desative para enviar sempre ao nexus-gateway (usa o cache L2 do gateway)',
        });
        this._settings.bind('local-cache', localCacheRow, 'active', 0);
        group.add(localCacheRow);

        const gatewayRow = new Adw.ActionRow({
            title: 'Gateway (saúde e catálogo)',
            subtitle: 'Clique em Testar para verificar /health e carregar /v1/models',
        });
        const probeBtn = new Gtk.Button({
            label: 'Testar',
            valign: Gtk.Align.CENTER,
        });
        const modelsCombo = new Gtk.ComboBoxText({
            valign: Gtk.Align.CENTER,
            visible: false,
        });
        let loadedModels = [];
        modelsCombo.connect('changed', () => {
            const idx = modelsCombo.get_active();
            if (idx >= 0 && idx < loadedModels.length) {
                const chosen = loadedModels[idx];
                modelRow.set_text(chosen);
                this._settings.set_string('model-name', chosen);
            }
        });
        probeBtn.connect('clicked', () => {
            probeBtn.set_sensitive(false);
            gatewayRow.set_subtitle('Verificando gateway…');
            const endpoint = this._settings.get_string('api-endpoint');
            const apiKey = this._settings.get_string('api-key');
            Promise.all([
                probeGatewayHealth({ endpoint, timeoutSeconds: 5 }),
                fetchGatewayModels({ endpoint, apiKey, timeoutSeconds: 5 }).catch(() => []),
            ])
                .then(([health, models]) => {
                    loadedModels = models;
                    modelsCombo.remove_all();
                    for (const id of models)
                        modelsCombo.append_text(id);
                    modelsCombo.set_visible(models.length > 0);
                    const currentModel = this._settings.get_string('model-name');
                    const currentIdx = models.indexOf(currentModel);
                    if (currentIdx >= 0)
                        modelsCombo.set_active(currentIdx);
                    const state = health.ok ? `Online (${health.detail})` : `Erro (${health.detail})`;
                    gatewayRow.set_subtitle(`${state} · ${models.length} modelo(s)`);
                })
                .catch(error => {
                    modelsCombo.set_visible(false);
                    gatewayRow.set_subtitle(`Offline — ${error?.message ?? error}`);
                })
                .finally(() => {
                    probeBtn.set_sensitive(true);
                });
        });
        gatewayRow.add_suffix(modelsCombo);
        gatewayRow.add_suffix(probeBtn);
        group.add(gatewayRow);

        const timeoutAdjustment = new Gtk.Adjustment({
            lower: 5,
            upper: 600,
            step_increment: 5,
            page_increment: 30,
            value: this._settings.get_int('request-timeout'),
        });
        const timeoutRow = new Adw.SpinRow({
            title: 'Timeout (segundos)',
            adjustment: timeoutAdjustment,
            digits: 0,
        });
        group.add(timeoutRow);
        timeoutRow.connect('notify::value', row => {
            this._settings.set_int('request-timeout', Math.round(row.get_value()));
        });
    }

    // ------------------------------------------------------------------
    // Shortcuts
    // ------------------------------------------------------------------

    _buildShortcutsGroup(page) {
        this._shortcutGroup = new Adw.PreferencesGroup({
            title: 'Atalhos e prompts',
            description:
                'Cada linha mostra a tecla, a ação e o prompt. Expanda para editar. ' +
                'Use um modelo de prompt para preencher rapidamente.',
        });
        page.add(this._shortcutGroup);

        this._warningRow = new Adw.ActionRow({
            title: 'Avisos de configuração',
            visible: false,
        });

        this._addRow = new Adw.ActionRow({
            title: 'Adicionar atalho',
            subtitle: 'Capture a tecla e escreva o prompt deste atalho',
        });
        const addButton = new Gtk.Button({
            label: 'Adicionar',
            valign: Gtk.Align.CENTER,
        });
        addButton.add_css_class('suggested-action');
        addButton.connect('clicked', () => this._addShortcut());
        this._addRow.add_suffix(addButton);
        this._addRow.set_activatable_widget(addButton);

        this._restoreRow = new Adw.ActionRow({
            title: 'Restaurar atalhos padrão',
            subtitle: 'Substitui a lista atual pelos 5 atalhos principais + modelos sem tecla',
        });
        const restoreButton = new Gtk.Button({
            label: 'Restaurar',
            valign: Gtk.Align.CENTER,
        });
        restoreButton.add_css_class('destructive-action');
        restoreButton.connect('clicked', () => this._restoreDefaults());
        this._restoreRow.add_suffix(restoreButton);
        this._restoreRow.set_activatable_widget(restoreButton);

        // One Super chord opens the command bar; all actions are then single
        // keys inside it, so normal Super+letter behavior is left untouched.
        const commandRow = new Adw.ActionRow({
            title: 'Tecla de comandos Super',
            subtitle:
                'Super+; abre a barra · C=coletar V=escrever X=mover · 1–5 enfileira modelos',
        });
        const commandButton = new Gtk.Button({
            label: this._accelLabel(this._settings.get_string('command-accel')),
            valign: Gtk.Align.CENTER,
        });
        this._attachCommandCapture(commandButton);
        commandRow.add_suffix(commandButton);
        commandRow.set_activatable_widget(commandButton);
        this._shortcutGroup.add(commandRow);

        this._rebuildShortcutRows();
    }

    _rebuildShortcutRows() {
        for (const row of this._mountedRows)
            this._shortcutGroup.remove(row);
        this._mountedRows = [];

        this._shortcutGroup.add(this._warningRow);
        this._mountedRows.push(this._warningRow);

        this._shortcuts.forEach((shortcut, index) => {
            const row = this._createShortcutRow(shortcut, index);
            this._shortcutGroup.add(row);
            this._mountedRows.push(row);
        });

        this._shortcutGroup.add(this._addRow);
        this._mountedRows.push(this._addRow);
        this._shortcutGroup.add(this._restoreRow);
        this._mountedRows.push(this._restoreRow);

        this._refreshWarnings();
    }

    _shortcutSubtitle(shortcut) {
        const accel = shortcut.accel ? this._accelLabel(shortcut.accel) : 'sem atalho';
        const action = modeLabel(shortcut.mode);
        const prompt = needsPrompt(shortcut.mode) && shortcut.prompt
            ? ` · ${preview(shortcut.prompt, 60)}`
            : '';
        return `${accel} · ${action}${prompt}`;
    }

    _createShortcutRow(shortcut, index) {
        const expander = new Adw.ExpanderRow({
            title: shortcut.label || `Atalho ${index + 1}`,
            subtitle: this._shortcutSubtitle(shortcut),
        });
        const refreshSubtitle = () => expander.set_subtitle(this._shortcutSubtitle(shortcut));

        const removeButton = new Gtk.Button({
            icon_name: 'user-trash-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: 'Remover este atalho',
        });
        removeButton.add_css_class('flat');
        removeButton.connect('clicked', () => this._removeShortcut(shortcut));
        expander.add_suffix(removeButton);

        const nameRow = new Adw.EntryRow({
            title: 'Nome',
            text: shortcut.label,
        });
        nameRow.connect('notify::text', row => {
            shortcut.label = row.get_text();
            expander.set_title(shortcut.label || `Atalho ${index + 1}`);
            this._scheduleSave();
        });
        expander.add_row(nameRow);

        const accelRow = new Adw.ActionRow({
            title: 'Atalho',
            subtitle: 'Clique na combinação e pressione a nova tecla',
        });
        const accelButton = new Gtk.Button({
            label: this._accelLabel(shortcut.accel),
            valign: Gtk.Align.CENTER,
        });
        this._attachKeyCapture(accelButton, shortcut, expander, refreshSubtitle);
        accelRow.add_suffix(accelButton);
        accelRow.set_activatable_widget(accelButton);
        expander.add_row(accelRow);

        const modeRow = new Adw.ComboRow({
            title: 'Ação',
            model: Gtk.StringList.new(MODES.map(mode => modeLabel(mode))),
            selected: Math.max(0, MODES.indexOf(shortcut.mode)),
            // The popup inherits the row width; without this it clips labels.
            width_request: 340,
        });
        expander.add_row(modeRow);

        const promptBox = this._buildPromptBox(shortcut, refreshSubtitle);
        promptBox.set_visible(needsPrompt(shortcut.mode));
        expander.add_row(promptBox);

        modeRow.connect('notify::selected', row => {
            shortcut.mode = MODES[row.get_selected()] ?? 'push-process';
            promptBox.set_visible(needsPrompt(shortcut.mode));
            refreshSubtitle();
            this._scheduleSave();
        });

        return expander;
    }

    _buildPromptBox(shortcut, refreshSubtitle) {
        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            margin_top: 8,
            margin_bottom: 8,
            margin_start: 12,
            margin_end: 12,
        });

        const buffer = new Gtk.TextBuffer();
        buffer.set_text(shortcut.prompt ?? '', -1);

        // Ready-made prompt templates: picking one fills the editor below.
        const templateRow = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
        });
        const templateLabel = new Gtk.Label({
            label: 'Modelo de prompt',
            xalign: 0,
        });
        templateLabel.add_css_class('dim-label');
        const combo = new Gtk.ComboBoxText({ hexpand: true });
        combo.append_text('(personalizado)');
        for (const template of PROMPT_TEMPLATES)
            combo.append_text(template.label);
        combo.set_active(0);
        combo.connect('changed', () => {
            const index = combo.get_active();
            if (index > 0) {
                buffer.set_text(PROMPT_TEMPLATES[index - 1].prompt, -1);
            }
        });
        templateRow.append(templateLabel);
        templateRow.append(combo);
        box.append(templateRow);

        const view = new Gtk.TextView({
            buffer,
            wrap_mode: Gtk.WrapMode.WORD_CHAR,
            height_request: 84,
            top_margin: 6,
            bottom_margin: 6,
            left_margin: 6,
            right_margin: 6,
        });
        const frame = new Gtk.Frame({ child: view });
        box.append(frame);

        buffer.connect('changed', () => {
            const [start, end] = buffer.get_bounds();
            shortcut.prompt = buffer.get_text(start, end, false);
            if (refreshSubtitle)
                refreshSubtitle();
            this._scheduleSave();
        });

        return box;
    }

    _attachKeyCapture(button, shortcut, expander, refreshSubtitle) {
        let capturing = false;
        const controller = new Gtk.EventControllerKey();
        button.add_controller(controller);

        const restoreLabel = () => button.set_label(this._accelLabel(shortcut.accel));

        button.connect('clicked', () => {
            capturing = true;
            button.set_label('Pressione a combinação…');
            button.grab_focus();
        });

        controller.connect('key-pressed', (_controller, keyval, _keycode, state) => {
            if (!capturing)
                return false;

            if (MODIFIER_KEYS.has(keyval))
                return true;

            if (keyval === Gdk.KEY_Escape) {
                capturing = false;
                restoreLabel();
                return true;
            }

            const mods = state & MOD_MASK;

            if (
                (keyval === Gdk.KEY_BackSpace || keyval === Gdk.KEY_Delete) &&
                mods === 0
            ) {
                shortcut.accel = '';
                capturing = false;
                restoreLabel();
                if (refreshSubtitle)
                    refreshSubtitle();
                this._scheduleSave(true);
                return true;
            }

            const hasModifier =
                mods &
                (Gdk.ModifierType.SUPER_MASK |
                    Gdk.ModifierType.ALT_MASK |
                    Gdk.ModifierType.CONTROL_MASK |
                    Gdk.ModifierType.HYPER_MASK);
            if (!hasModifier) {
                button.set_label('Use Super, Alt ou Ctrl');
                return true;
            }

            const accel = Gtk.accelerator_name(keyval, mods);
            const [valid] = Gtk.accelerator_parse(accel);
            if (!valid) {
                button.set_label('Combinação inválida');
                return true;
            }

            shortcut.accel = canonicalAccel(accel);
            capturing = false;
            restoreLabel();
            if (refreshSubtitle)
                refreshSubtitle();
            this._scheduleSave(true);
            return true;
        });
    }

    _accelLabel(accel) {
        if (!accel)
            return 'Definir…';
        const [ok, keyval, mods] = Gtk.accelerator_parse(accel);
        if (!ok)
            return accel;
        return Gtk.accelerator_get_label(keyval, mods);
    }

    /** Capture the single leader chord (separate from the per-action list). */
    _attachCommandCapture(button) {
        let capturing = false;
        const controller = new Gtk.EventControllerKey();
        button.add_controller(controller);
        const restore = () =>
            button.set_label(this._accelLabel(this._settings.get_string('command-accel')));

        button.connect('clicked', () => {
            capturing = true;
            button.set_label('Pressione a combinação…');
            button.grab_focus();
        });

        controller.connect('key-pressed', (_controller, keyval, _keycode, state) => {
            if (!capturing)
                return false;
            if (MODIFIER_KEYS.has(keyval))
                return true;
            if (keyval === Gdk.KEY_Escape) {
                capturing = false;
                restore();
                return true;
            }
            const mods = state & MOD_MASK;
            if (!mods) {
                button.set_label('Use Super, Alt ou Ctrl');
                return true;
            }
            const accel = Gtk.accelerator_name(keyval, mods);
            const [valid] = Gtk.accelerator_parse(accel);
            if (!valid) {
                button.set_label('Combinação inválida');
                return true;
            }
            this._settings.set_string('command-accel', normalizeCommandAccel(accel));
            capturing = false;
            restore();
            return true;
        });
    }

    _addShortcut() {
        if (this._shortcuts.length >= MAX_SHORTCUTS) {
            this._showWarning(`Limite de ${MAX_SHORTCUTS} atalhos atingido`);
            return;
        }
        this._shortcuts.push({
            id: makeId(),
            label: `Atalho ${this._shortcuts.length + 1}`,
            accel: '',
            mode: 'push-process',
            prompt: '',
        });
        this._rebuildShortcutRows();
        this._scheduleSave(true);
    }

    _removeShortcut(shortcut) {
        const index = this._shortcuts.indexOf(shortcut);
        if (index >= 0)
            this._shortcuts.splice(index, 1);
        this._rebuildShortcutRows();
        this._scheduleSave(true);
    }

    _restoreDefaults() {
        this._shortcuts = defaultShortcuts();
        this._rebuildShortcutRows();
        this._scheduleSave(true);
    }

    _refreshWarnings() {
        const { errors, warnings } = validateShortcuts(this._shortcuts);
        const messages = [...errors, ...warnings]
            .map(item => `#${item.index + 1} ${item.message}`)
            .filter((message, index, all) => all.indexOf(message) === index);

        if (messages.length === 0) {
            this._warningRow.set_visible(false);
            return;
        }
        this._warningRow.set_subtitle(messages.join(' · '));
        this._warningRow.set_visible(true);
    }

    _showWarning(message) {
        this._warningRow.set_subtitle(message);
        this._warningRow.set_visible(true);
    }

    _scheduleSave(immediate = false) {
        if (this._saveSourceId) {
            GLib.source_remove(this._saveSourceId);
            this._saveSourceId = 0;
        }
        if (immediate) {
            this._flushSave();
            return;
        }
        this._saveSourceId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            350,
            () => {
                this._saveSourceId = 0;
                this._flushSave();
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _flushSave() {
        if (this._saveSourceId) {
            GLib.source_remove(this._saveSourceId);
            this._saveSourceId = 0;
        }
        saveShortcuts(this._settings, this._shortcuts.slice(0, MAX_SHORTCUTS));
        this._refreshWarnings();
    }

    // ------------------------------------------------------------------
    // Feedback (notifications + status chip)
    // ------------------------------------------------------------------

    _buildFeedbackGroup(page) {
        const group = new Adw.PreferencesGroup({
            title: 'Notificações e estado',
            description:
                'Cada operação mostra um painel temporário com o que foi feito. ' +
                'As notificações do sistema ficam reservadas para erros por padrão.',
        });
        page.add(group);

        const notifyRow = new Adw.ComboRow({
            title: 'Notificações do sistema',
            model: Gtk.StringList.new(NOTIFY_LEVELS.map(level => NOTIFY_LEVEL_LABELS[level])),
            selected: NOTIFY_LEVELS.indexOf(
                normalizeNotifyLevel(this._settings.get_string('notify-level'))
            ),
        });
        notifyRow.connect('notify::selected', row => {
            this._settings.set_string('notify-level', NOTIFY_LEVELS[row.get_selected()]);
        });
        group.add(notifyRow);

        const chipRow = new Adw.SwitchRow({
            title: 'Mostrar estado no ecrã',
            subtitle: 'Painel temporário com a última operação (sem notificação do sistema)',
        });
        this._settings.bind('status-chip', chipRow, 'active', 0);
        group.add(chipRow);

        const badgeRow = new Adw.SwitchRow({
            title: 'Distintivo da fila',
            subtitle:
                'Mostra a profundidade da fila e o próximo passo enquanto houver trabalho pendente',
        });
        this._settings.bind('queue-badge', badgeRow, 'active', 0);
        group.add(badgeRow);

        const autoRow = new Adw.SwitchRow({
            title: 'Fila por natureza',
            subtitle:
                'Coleções e processamentos entram numa fila serial; desative para voltar ao modo ocupado',
        });
        this._settings.bind('queue-auto', autoRow, 'active', 0);
        group.add(autoRow);

        const ledRow = new Adw.SwitchRow({
            title: 'Feedback LED (led-vibe-engine)',
            subtitle: 'Pisca verde em inferência concluída, ciano em cache e vermelho em erro',
        });
        this._settings.bind('led-enabled', ledRow, 'active', 0);
        group.add(ledRow);

        const ledEndpointRow = new Adw.EntryRow({
            title: 'Endpoint LED',
            text: this._settings.get_string('led-endpoint'),
        });
        group.add(ledEndpointRow);
        ledEndpointRow.connect('notify::text', row => {
            this._settings.set_string('led-endpoint', row.get_text());
        });

        const secondsRow = new Adw.SpinRow({
            title: 'Duração do estado (segundos)',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 15,
                step_increment: 1,
                page_increment: 5,
                value: this._settings.get_int('status-seconds'),
            }),
            digits: 0,
        });
        secondsRow.connect('notify::value', row => {
            this._settings.set_int('status-seconds', Math.round(row.get_value()));
        });
        group.add(secondsRow);
    }

    // ------------------------------------------------------------------
    // Stack / FIFO / history
    // ------------------------------------------------------------------

    _buildStackGroup(page) {
        const group = new Adw.PreferencesGroup({ title: 'Nexus — pilha, fila e histórico' });
        page.add(group);

        this._stackRow = new Adw.ActionRow({ title: 'Pilha LIFO' });
        group.add(this._stackRow);

        this._fifoRow = new Adw.ActionRow({ title: 'Fila FIFO' });
        group.add(this._fifoRow);

        const clearStack = new Gtk.Button({
            label: 'Limpar',
            valign: Gtk.Align.CENTER,
        });
        clearStack.add_css_class('destructive-action');
        clearStack.connect('clicked', () => {
            store.saveStack(null, store.emptyState());
            this._refreshStackRows();
        });
        this._stackRow.add_suffix(clearStack);

        const clearFifo = new Gtk.Button({
            label: 'Limpar',
            valign: Gtk.Align.CENTER,
        });
        clearFifo.add_css_class('destructive-action');
        clearFifo.connect('clicked', () => {
            store.saveFifo(null, store.emptyState());
            this._refreshStackRows();
        });
        this._fifoRow.add_suffix(clearFifo);

        const dirRow = new Adw.ActionRow({
            title: 'Pasta de dados',
            subtitle: store.dataDir(),
        });
        group.add(dirRow);

        this._historyRow = new Adw.ActionRow({
            title: 'Histórico',
            subtitle: 'Log append-only de inferências (visível no histórico visual)',
        });
        const clearHistory = new Gtk.Button({
            label: 'Limpar histórico',
            valign: Gtk.Align.CENTER,
        });
        clearHistory.add_css_class('destructive-action');
        clearHistory.connect('clicked', () => {
            store.clearHistory(null);
            this._refreshStackRows();
        });
        this._historyRow.add_suffix(clearHistory);
        group.add(this._historyRow);

        this._refreshStackRows();
    }

    _refreshStackRows() {
        const stack = store.loadStack();
        const fifo = store.loadFifo();
        const history = store.loadHistory();
        const top = store.peek(stack);

        this._stackRow.set_title(`Pilha do Nexus (${stack.items.length})`);
        this._stackRow.set_subtitle(
            top ? `${top.kind === 'result' ? 'resultado' : 'entrada'}: ${preview(top.text)}` : 'vazia'
        );

        this._fifoRow.set_title(`Fila FIFO (${fifo.items.length})`);
        this._fifoRow.set_subtitle(
            fifo.items.length
                ? `próximo: ${preview(fifo.items[0].prompt, 110)}`
                : 'vazia'
        );

        this._historyRow.set_title(`Histórico (${history.length})`);
    }

    // ------------------------------------------------------------------
    // Help — concrete direct/indirect examples
    // ------------------------------------------------------------------

    _buildHelpGroup(page) {
        const group = new Adw.PreferencesGroup({
            title: 'Como funciona — exemplos',
            description: 'O Nexus tem um clipboard próprio; o do sistema só é tocado por importação/exportação explícita.',
        });
        page.add(group);

        const examples = [
            [
                'Direto — corrigir um texto',
                'Copie o texto (Ctrl+C) → Alt+Super+V processa e guarda no Nexus → Alt+Super+X copia o resultado para colar noutro app.',
            ],
            [
                'Indireto — refinar em cadeia',
                'Alt+Super+C reaplica o prompt ao topo as vezes que quiser; cada resultado vira um novo item. Alt+Super+Z volta atrás.',
            ],
            [
                'Ver e reutilizar qualquer item',
                'Alt+Super+H abre o histórico visual: pesquise, Enter copia para o sistema, Ctrl+Enter reutiliza como entrada, Del remove.',
            ],
            [
                'Modelos de prompt prontos',
                'No separador Prompts do histórico, Enter enfileira um modelo. Aqui em Preferências, escolha um modelo para preencher o prompt de um atalho.',
            ],
            [
                'Encadear vários prompts',
                'Enfileire prompts (ação "Enfileirar prompt") e use "Rodar próximo da fila" ou "Rodar fila inteira". Um passo só é consumido após sucesso.',
            ],
            [
                'Importar sem processar',
                'A ação "Importar do sistema (sem processar)" guarda o clipboard no Nexus sem chamar o modelo.',
            ],
        ];
        for (const [title, subtitle] of examples)
            group.add(new Adw.ActionRow({ title, subtitle }));
    }
}