/**
 * Client half of the Quick Buttons bundle.
 *
 * Buttons belong to exactly one conversation. A session-scoped bridge in
 * `conversation.input.dock` (rendering nothing) publishes the open session to a
 * frame-wide widget in `shell.overlay`. The widget renders a small floating pill
 * at the right edge; expanding it lists that session's buttons. Clicking a
 * button sends its prompt or runs its command and reports the outcome in an
 * auto-dismissing toast, never inside the conversation flow.
 */
window.__ModuleLoader__.load({
  id: 'dsh-quick-buttons',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'quick-buttons'
    const STATE_ROUTE = '/plugin/quick-buttons/state'
    const DELETE_ROUTE = '/plugin/quick-buttons/delete'
    const RUN_ROUTE = '/plugin/quick-buttons/run'
    const POLL_MS = 3000
    const TOAST_MS = 15000
    const SENT_MS = 3000
    const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

    /* ---------------------------------------------------------------- session */

    let activeSessionId = null
    const activeListeners = new Set()

    function setActiveSession(id) {
      if (activeSessionId === id) return
      activeSessionId = id
      for (const listener of [...activeListeners]) listener()
    }

    function subscribeActive(listener) {
      activeListeners.add(listener)
      return () => activeListeners.delete(listener)
    }

    /** Publishes the conversation currently displayed; renders nothing itself. */
    function SessionBridge({ sessionId }) {
      React.useEffect(() => {
        setActiveSession(sessionId)
        return () => setActiveSession(null)
      }, [sessionId])
      return null
    }

    /* ---------------------------------------------------------------- locales */

    const zh = {
      'pill.aria': '本会话快捷按钮（{count} 个）',
      'panel.title': '快捷按钮',
      'panel.sub': '只在本会话显示',
      'panel.close': '关闭快捷按钮面板',
      'panel.empty': '本会话还没有快捷按钮。让 Agent 创建一个，例如“做一个运行 pnpm test 的按钮”。',
      'run.title': '发送「{label}」：{instruction}',
      'run.aria': '发送指令：{label}',
      'run.command.title': '运行命令：{command}',
      'run.command.aria': '运行命令：{label}',
      'delete.title': '删除该快捷按钮',
      'delete.aria': '删除快捷按钮 {label}',
      'delete.confirm': '删除「{label}」？',
      'delete.scope': '删除后本会话不再显示该按钮',
      'delete.yes': '删除',
      'delete.no': '取消',
      'sent': '已发送「{label}」',
      'toast.close': '关闭弹窗',
      'bash.running': '正在运行「{label}」…',
      'bash.done': '完成',
      'bash.exit': '退出码 {code}',
      'bash.signal': '被 {signal} 终止',
      'bash.timeout': '{seconds} 秒后超时终止',
      'bash.timedOut': '超时终止',
      'bash.duration': '{seconds} 秒',
      'bash.output.empty': '（无输出）',
      'bash.truncated': '输出较长，仅显示末尾',
      'bash.panel.aria': '命令运行结果：{label}',
      'bash.output.aria': '命令输出',
      'bash.sandboxDenied': '沙箱拒绝执行该命令',
      'bash.sandboxRunnerFailed': '沙箱运行器失败，命令未执行',
      'error.send': '无法发送指令，请重试。',
      'error.delete': '删除失败，请重试。',
      'error.run': '命令执行失败，请重试。',
      'error.session': '会话还没有开始，请先发送一条消息，再使用命令按钮。',
    }
    const en = {
      'pill.aria': 'Quick buttons in this conversation ({count})',
      'panel.title': 'Quick buttons',
      'panel.sub': 'This conversation only',
      'panel.close': 'Close quick buttons',
      'panel.empty': 'No quick buttons in this conversation yet. Ask the agent for one, for example "make a button that runs pnpm test".',
      'run.title': 'Send "{label}": {instruction}',
      'run.aria': 'Send instruction: {label}',
      'run.command.title': 'Run command: {command}',
      'run.command.aria': 'Run command: {label}',
      'delete.title': 'Delete this quick button',
      'delete.aria': 'Delete quick button {label}',
      'delete.confirm': 'Delete "{label}"?',
      'delete.scope': 'This conversation stops showing the button',
      'delete.yes': 'Delete',
      'delete.no': 'Cancel',
      'sent': 'Sent "{label}"',
      'toast.close': 'Dismiss',
      'bash.running': 'Running "{label}"…',
      'bash.done': 'Completed',
      'bash.exit': 'Exit code {code}',
      'bash.signal': 'Terminated by {signal}',
      'bash.timeout': 'Timed out after {seconds}s',
      'bash.timedOut': 'Timed out',
      'bash.duration': '{seconds}s',
      'bash.output.empty': '(no output)',
      'bash.truncated': 'Output is long; showing the end only',
      'bash.panel.aria': 'Command output: {label}',
      'bash.output.aria': 'Command output',
      'bash.sandboxDenied': 'The sandbox denied this command',
      'bash.sandboxRunnerFailed': 'The sandbox runner failed; the command did not run',
      'error.send': 'Could not send the instruction. Try again.',
      'error.delete': 'Delete failed. Try again.',
      'error.run': 'The command could not run. Try again.',
      'error.session': 'This session has not started yet. Send a message first, then run the command.',
    }
    const ja = {
      'pill.aria': 'このセッションのクイックボタン（{count} 件）',
      'panel.title': 'クイックボタン',
      'panel.sub': 'このセッションのみ',
      'panel.close': 'クイックボタンを閉じる',
      'panel.empty': 'このセッションにはまだクイックボタンがありません。Agent に「pnpm test を実行するボタンを作って」のように依頼してください。',
      'run.title': '「{label}」を送信：{instruction}',
      'run.aria': '指示を送信：{label}',
      'run.command.title': 'コマンドを実行：{command}',
      'run.command.aria': 'コマンドを実行：{label}',
      'delete.title': 'このクイックボタンを削除',
      'delete.aria': 'クイックボタン「{label}」を削除',
      'delete.confirm': '「{label}」を削除しますか？',
      'delete.scope': 'このセッションでは表示されなくなります',
      'delete.yes': '削除',
      'delete.no': 'キャンセル',
      'sent': '「{label}」を送信しました',
      'toast.close': '閉じる',
      'bash.running': '「{label}」を実行中…',
      'bash.done': '完了',
      'bash.exit': '終了コード {code}',
      'bash.signal': '{signal} で終了',
      'bash.timeout': '{seconds} 秒でタイムアウト',
      'bash.timedOut': 'タイムアウト',
      'bash.duration': '{seconds} 秒',
      'bash.output.empty': '（出力なし）',
      'bash.truncated': '出力が長いため末尾のみ表示します',
      'bash.panel.aria': 'コマンド実行結果：{label}',
      'bash.output.aria': 'コマンド出力',
      'bash.sandboxDenied': 'サンドボックスがこのコマンドを拒否しました',
      'bash.sandboxRunnerFailed': 'サンドボックス実行器が失敗し、コマンドは実行されませんでした',
      'error.send': '指示を送信できませんでした。もう一度お試しください。',
      'error.delete': '削除に失敗しました。もう一度お試しください。',
      'error.run': 'コマンドを実行できませんでした。もう一度お試しください。',
      'error.session': 'このセッションはまだ開始されていません。先にメッセージを送信してからコマンドを実行してください。',
    }
    const es = {
      'pill.aria': 'Botones rápidos de esta conversación ({count})',
      'panel.title': 'Botones rápidos',
      'panel.sub': 'Solo esta conversación',
      'panel.close': 'Cerrar los botones rápidos',
      'panel.empty': 'Esta conversación aún no tiene botones rápidos. Pídele al agente uno, por ejemplo «crea un botón que ejecute pnpm test».',
      'run.title': 'Enviar «{label}»: {instruction}',
      'run.aria': 'Enviar instrucción: {label}',
      'run.command.title': 'Ejecutar comando: {command}',
      'run.command.aria': 'Ejecutar comando: {label}',
      'delete.title': 'Eliminar este botón rápido',
      'delete.aria': 'Eliminar el botón rápido {label}',
      'delete.confirm': '¿Eliminar «{label}»?',
      'delete.scope': 'Esta conversación deja de mostrar el botón',
      'delete.yes': 'Eliminar',
      'delete.no': 'Cancelar',
      'sent': '«{label}» enviado',
      'toast.close': 'Cerrar',
      'bash.running': 'Ejecutando «{label}»…',
      'bash.done': 'Completado',
      'bash.exit': 'Código de salida {code}',
      'bash.signal': 'Terminado por {signal}',
      'bash.timeout': 'Se agotó el tiempo tras {seconds} s',
      'bash.timedOut': 'Tiempo agotado',
      'bash.duration': '{seconds} s',
      'bash.output.empty': '(sin salida)',
      'bash.truncated': 'La salida es larga; solo se muestra el final',
      'bash.panel.aria': 'Salida del comando: {label}',
      'bash.output.aria': 'Salida del comando',
      'bash.sandboxDenied': 'El sandbox denegó este comando',
      'bash.sandboxRunnerFailed': 'El ejecutor del sandbox falló; el comando no se ejecutó',
      'error.send': 'No se pudo enviar la instrucción. Inténtalo de nuevo.',
      'error.delete': 'No se pudo eliminar. Inténtalo de nuevo.',
      'error.run': 'No se pudo ejecutar el comando. Inténtalo de nuevo.',
      'error.session': 'Esta sesión aún no ha comenzado. Envía un mensaje primero y luego ejecuta el comando.',
    }
    const fr = {
      'pill.aria': 'Boutons rapides de cette conversation ({count})',
      'panel.title': 'Boutons rapides',
      'panel.sub': 'Cette conversation uniquement',
      'panel.close': 'Fermer les boutons rapides',
      'panel.empty': 'Cette conversation n’a pas encore de bouton rapide. Demandez-en un à l’agent, par exemple « crée un bouton qui lance pnpm test ».',
      'run.title': 'Envoyer « {label} » : {instruction}',
      'run.aria': 'Envoyer l’instruction : {label}',
      'run.command.title': 'Exécuter la commande : {command}',
      'run.command.aria': 'Exécuter la commande : {label}',
      'delete.title': 'Supprimer ce bouton rapide',
      'delete.aria': 'Supprimer le bouton rapide {label}',
      'delete.confirm': 'Supprimer « {label} » ?',
      'delete.scope': 'Cette conversation ne l’affichera plus',
      'delete.yes': 'Supprimer',
      'delete.no': 'Annuler',
      'sent': '« {label} » envoyé',
      'toast.close': 'Fermer',
      'bash.running': 'Exécution de « {label} »…',
      'bash.done': 'Terminé',
      'bash.exit': 'Code de sortie {code}',
      'bash.signal': 'Arrêté par {signal}',
      'bash.timeout': 'Délai de {seconds} s dépassé',
      'bash.timedOut': 'Délai dépassé',
      'bash.duration': '{seconds} s',
      'bash.output.empty': '(aucune sortie)',
      'bash.truncated': 'Sortie longue : seule la fin est affichée',
      'bash.panel.aria': 'Sortie de la commande : {label}',
      'bash.output.aria': 'Sortie de la commande',
      'bash.sandboxDenied': 'Le bac à sable a refusé cette commande',
      'bash.sandboxRunnerFailed': 'L’exécuteur du bac à sable a échoué ; la commande n’a pas été exécutée',
      'error.send': 'Impossible d’envoyer l’instruction. Réessayez.',
      'error.delete': 'Échec de la suppression. Réessayez.',
      'error.run': 'Impossible d’exécuter la commande. Réessayez.',
      'error.session': 'Cette session n’a pas encore démarré. Envoyez d’abord un message, puis exécutez la commande.',
    }
    const de = {
      'pill.aria': 'Schnellbuttons in dieser Unterhaltung ({count})',
      'panel.title': 'Schnellbuttons',
      'panel.sub': 'Nur diese Unterhaltung',
      'panel.close': 'Schnellbuttons schließen',
      'panel.empty': 'Diese Unterhaltung hat noch keine Schnellbuttons. Bitten Sie den Agenten um einen, zum Beispiel „Erstelle einen Button, der pnpm test ausführt“.',
      'run.title': '„{label}“ senden: {instruction}',
      'run.aria': 'Anweisung senden: {label}',
      'run.command.title': 'Befehl ausführen: {command}',
      'run.command.aria': 'Befehl ausführen: {label}',
      'delete.title': 'Diesen Schnellbutton löschen',
      'delete.aria': 'Schnellbutton {label} löschen',
      'delete.confirm': '„{label}“ löschen?',
      'delete.scope': 'Diese Unterhaltung zeigt den Button nicht mehr',
      'delete.yes': 'Löschen',
      'delete.no': 'Abbrechen',
      'sent': '„{label}“ gesendet',
      'toast.close': 'Schließen',
      'bash.running': '„{label}“ wird ausgeführt…',
      'bash.done': 'Abgeschlossen',
      'bash.exit': 'Exit-Code {code}',
      'bash.signal': 'Durch {signal} beendet',
      'bash.timeout': 'Zeitüberschreitung nach {seconds} s',
      'bash.timedOut': 'Zeitüberschreitung',
      'bash.duration': '{seconds} s',
      'bash.output.empty': '(keine Ausgabe)',
      'bash.truncated': 'Ausgabe ist lang; nur das Ende wird angezeigt',
      'bash.panel.aria': 'Befehlsausgabe: {label}',
      'bash.output.aria': 'Befehlsausgabe',
      'bash.sandboxDenied': 'Die Sandbox hat diesen Befehl abgelehnt',
      'bash.sandboxRunnerFailed': 'Der Sandbox-Runner ist fehlgeschlagen; der Befehl wurde nicht ausgeführt',
      'error.send': 'Anweisung konnte nicht gesendet werden. Versuchen Sie es erneut.',
      'error.delete': 'Löschen fehlgeschlagen. Versuchen Sie es erneut.',
      'error.run': 'Der Befehl konnte nicht ausgeführt werden. Versuchen Sie es erneut.',
      'error.session': 'Diese Sitzung wurde noch nicht gestartet. Senden Sie zuerst eine Nachricht und führen Sie den Befehl dann aus.',
    }
    const ru = {
      'pill.aria': 'Быстрые кнопки этого диалога ({count})',
      'panel.title': 'Быстрые кнопки',
      'panel.sub': 'Только этот диалог',
      'panel.close': 'Закрыть быстрые кнопки',
      'panel.empty': 'В этом диалоге пока нет быстрых кнопок. Попросите агента создать ее, например «создай кнопку, которая запускает pnpm test».',
      'run.title': 'Отправить «{label}»: {instruction}',
      'run.aria': 'Отправить инструкцию: {label}',
      'run.command.title': 'Выполнить команду: {command}',
      'run.command.aria': 'Выполнить команду: {label}',
      'delete.title': 'Удалить эту быструю кнопку',
      'delete.aria': 'Удалить быструю кнопку {label}',
      'delete.confirm': 'Удалить «{label}»?',
      'delete.scope': 'Этот диалог больше не будет показывать кнопку',
      'delete.yes': 'Удалить',
      'delete.no': 'Отмена',
      'sent': '«{label}» отправлено',
      'toast.close': 'Закрыть',
      'bash.running': 'Выполняется «{label}»…',
      'bash.done': 'Готово',
      'bash.exit': 'Код выхода {code}',
      'bash.signal': 'Завершено по {signal}',
      'bash.timeout': 'Тайм-аут через {seconds} с',
      'bash.timedOut': 'Тайм-аут',
      'bash.duration': '{seconds} с',
      'bash.output.empty': '(нет вывода)',
      'bash.truncated': 'Вывод длинный; показан только конец',
      'bash.panel.aria': 'Вывод команды: {label}',
      'bash.output.aria': 'Вывод команды',
      'bash.sandboxDenied': 'Песочница отклонила эту команду',
      'bash.sandboxRunnerFailed': 'Исполнитель песочницы завершился ошибкой; команда не выполнена',
      'error.send': 'Не удалось отправить инструкцию. Повторите попытку.',
      'error.delete': 'Не удалось удалить. Повторите попытку.',
      'error.run': 'Не удалось выполнить команду. Повторите попытку.',
      'error.session': 'Этот сеанс еще не начат. Сначала отправьте сообщение, затем выполните команду.',
    }
    const pt = {
      'pill.aria': 'Botões rápidos desta conversa ({count})',
      'panel.title': 'Botões rápidos',
      'panel.sub': 'Somente esta conversa',
      'panel.close': 'Fechar os botões rápidos',
      'panel.empty': 'Esta conversa ainda não tem botões rápidos. Peça um ao agente, por exemplo "crie um botão que execute pnpm test".',
      'run.title': 'Enviar "{label}": {instruction}',
      'run.aria': 'Enviar instrução: {label}',
      'run.command.title': 'Executar comando: {command}',
      'run.command.aria': 'Executar comando: {label}',
      'delete.title': 'Excluir este botão rápido',
      'delete.aria': 'Excluir o botão rápido {label}',
      'delete.confirm': 'Excluir "{label}"?',
      'delete.scope': 'Esta conversa deixa de mostrar o botão',
      'delete.yes': 'Excluir',
      'delete.no': 'Cancelar',
      'sent': '"{label}" enviado',
      'toast.close': 'Fechar',
      'bash.running': 'Executando "{label}"…',
      'bash.done': 'Concluído',
      'bash.exit': 'Código de saída {code}',
      'bash.signal': 'Encerrado por {signal}',
      'bash.timeout': 'Tempo esgotado após {seconds} s',
      'bash.timedOut': 'Tempo esgotado',
      'bash.duration': '{seconds} s',
      'bash.output.empty': '(sem saída)',
      'bash.truncated': 'Saída longa; apenas o final é exibido',
      'bash.panel.aria': 'Saída do comando: {label}',
      'bash.output.aria': 'Saída do comando',
      'bash.sandboxDenied': 'O sandbox negou este comando',
      'bash.sandboxRunnerFailed': 'O executor do sandbox falhou; o comando não foi executado',
      'error.send': 'Não foi possível enviar a instrução. Tente novamente.',
      'error.delete': 'Falha ao excluir. Tente novamente.',
      'error.run': 'Não foi possível executar o comando. Tente novamente.',
      'error.session': 'Esta sessão ainda não foi iniciada. Envie uma mensagem primeiro e depois execute o comando.',
    }

    /* -------------------------------------------------------------------- css */

    const CSS = `
.dsh-qb-pill {
  position: fixed; right: 48px; top: 50%; transform: translateY(-50%); z-index: 60;
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 8px 6px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  box-shadow: var(--dsw-shadow-lv1);
}
.dsh-qb-pill-glyph { display: flex; align-items: center; justify-content: center; width: 14px; height: 14px; }
.dsh-qb-pill-count { font-size: 11px; font-weight: 600; }
.dsh-qb-panel {
  position: fixed; right: 48px; top: calc(50% - 30px); transform: translateY(-100%); z-index: 61;
  width: 280px; max-height: 42vh; display: flex; flex-direction: column;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1); box-shadow: var(--dsw-shadow-lv2);
  overflow: hidden;
}
.dsh-qb-panel-head {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 6px 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dsh-qb-panel-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dsh-qb-panel-sub { flex: 1; font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-qb-icon {
  border: 0; background: transparent; color: var(--dsw-alias-label-tertiary);
  cursor: pointer; min-width: 24px; padding: 0 4px; font-size: 14px; line-height: 1.2;
}
.dsh-qb-panel-body { overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 6px; }
.dsh-qb-empty { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); padding: 8px; }
.dsh-qb-item {
  display: flex; align-items: stretch; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.dsh-qb-item-run {
  flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px;
  border: 0; background: transparent; padding: 6px 8px; cursor: pointer; text-align: left;
  color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.4;
}
.dsh-qb-item-label { display: inline-flex; align-items: center; max-width: 100%; }
.dsh-qb-kind { color: var(--dsw-alias-label-tertiary); font-family: ${MONO}; font-size: 11px; margin-right: 5px; }
.dsh-qb-item-sub {
  font-family: ${MONO}; font-size: 10.5px; color: var(--dsw-alias-label-tertiary);
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-qb-item-del {
  border: 0; border-left: 1px solid var(--dsw-alias-border-l1); background: transparent;
  color: var(--dsw-alias-label-tertiary); min-width: 28px; padding: 0 8px; cursor: pointer; font-size: 13px;
}
.dsh-qb-confirm {
  display: flex; align-items: center; gap: 2px; padding: 4px 6px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2); font-size: 12px;
}
.dsh-qb-confirm-ask {
  flex: 1; min-width: 0; color: var(--dsw-alias-label-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-left: 3px;
}
.dsh-qb-confirm-yes, .dsh-qb-confirm-no {
  border: 0; background: transparent; font: inherit; font-size: 12px;
  color: var(--dsw-alias-label-primary); cursor: pointer; padding: 3px 7px; border-radius: var(--dsw-radius-xs);
}
.dsh-qb-confirm-yes { color: var(--dsw-alias-state-error-primary); }
.dsh-qb-toasts {
  position: fixed; right: 16px; bottom: 132px; z-index: 62;
  display: flex; flex-direction: column; gap: 8px;
  width: min(360px, calc(100vw - 32px)); pointer-events: none;
}
.dsh-qb-toast {
  pointer-events: auto; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1); box-shadow: var(--dsw-shadow-lv2);
}
.dsh-qb-toast-head { display: flex; align-items: center; gap: 8px; padding: 6px 4px 6px 10px; font-size: 12px; }
.dsh-qb-toast-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-primary); }
.dsh-qb-toast-state { white-space: nowrap; color: var(--dsw-alias-state-success-primary); }
.dsh-qb-toast-state.dsh-qb-bad { color: var(--dsw-alias-state-error-primary); }
.dsh-qb-toast-state.dsh-qb-neutral { color: var(--dsw-alias-label-secondary); }
.dsh-qb-toast-time { color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dsh-qb-toast-close {
  border: 0; background: transparent; color: var(--dsw-alias-label-tertiary);
  cursor: pointer; min-width: 22px; padding: 0 4px; font-size: 13px; line-height: 1;
}
.dsh-qb-toast-cmd {
  font-family: ${MONO}; font-size: 10.5px; color: var(--dsw-alias-label-tertiary);
  padding: 0 10px 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-qb-toast-output {
  margin: 0; max-height: 140px; overflow: auto; padding: 6px 10px;
  font-family: ${MONO}; font-size: 11px; line-height: 1.45;
  white-space: pre-wrap; word-break: break-word;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
}
.dsh-qb-toast-note { font-size: 11px; color: var(--dsw-alias-label-tertiary); padding: 4px 10px; }
.dsh-qb-pill:focus-visible, .dsh-qb-panel button:focus-visible, .dsh-qb-toasts button:focus-visible,
.dsh-qb-panel [tabindex]:focus-visible, .dsh-qb-toasts [tabindex]:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color); outline-offset: -2px;
}
@media (hover: hover) {
  .dsh-qb-pill:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-qb-item-run:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-qb-item-del:hover { color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-interactive-bg-hover-danger); }
  .dsh-qb-confirm-yes:hover { background: var(--dsw-alias-interactive-bg-hover-danger); }
  .dsh-qb-confirm-no:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-qb-toast-close:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-qb-icon:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
}
`

    /* ---------------------------------------------------------------- widget */

    function FloatingWidget({ t, runInstruction }) {
      const [sessionId, setSessionId] = React.useState(activeSessionId)
      const [buttons, setButtons] = React.useState([])
      const [open, setOpen] = React.useState(false)
      const [confirmId, setConfirmId] = React.useState(null)
      const [busyId, setBusyId] = React.useState(null)
      const [runningId, setRunningId] = React.useState(null)
      const [toasts, setToasts] = React.useState([])
      const [now, setNow] = React.useState(Date.now())
      const revision = React.useRef('')
      const pillRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const firstItemRef = React.useRef(null)
      const confirmYesRef = React.useRef(null)
      const itemDelRefs = React.useRef(new Map())
      const wasOpen = React.useRef(false)
      const seq = React.useRef(0)

      React.useEffect(() => {
        const sync = () => setSessionId(activeSessionId)
        sync()
        return subscribeActive(sync)
      }, [])

      React.useEffect(() => {
        setOpen(false)
        setConfirmId(null)
        setButtons([])
        revision.current = ''
        if (sessionId === null) return undefined
        let cancelled = false
        let loading = false
        async function load() {
          if (loading) return
          loading = true
          try {
            const headers = { accept: 'application/json' }
            if (revision.current !== '') headers['if-none-match'] = revision.current
            const response = await fetch(
              `${STATE_ROUTE}?sessionId=${encodeURIComponent(sessionId)}`,
              { headers, cache: 'no-store' },
            )
            if (response.status === 304) return
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            revision.current = response.headers.get('etag') ?? ''
            const payload = await response.json()
            if (!cancelled) setButtons(Array.isArray(payload?.buttons) ? payload.buttons : [])
          } catch (cause) {
            if (!cancelled) console.warn('[quick-buttons] could not load buttons:', cause)
          } finally {
            loading = false
          }
        }
        const refresh = () => {
          if (document.visibilityState !== 'hidden') void load()
        }
        void load()
        const timer = window.setInterval(refresh, POLL_MS)
        document.addEventListener('visibilitychange', refresh)
        window.addEventListener('focus', refresh)
        return () => {
          cancelled = true
          window.clearInterval(timer)
          document.removeEventListener('visibilitychange', refresh)
          window.removeEventListener('focus', refresh)
        }
      }, [sessionId])

      const hasToasts = toasts.length > 0
      React.useEffect(() => {
        if (!hasToasts) return undefined
        const timer = window.setInterval(() => {
          const at = Date.now()
          setToasts((prev) =>
            prev.filter((item) => item.expiresAt === null || item.expiresAt === undefined || item.expiresAt > at),
          )
        }, 250)
        return () => window.clearInterval(timer)
      }, [hasToasts])

      const hasRunningToast = toasts.some((item) => item.kind === 'running')
      React.useEffect(() => {
        if (!hasRunningToast) return undefined
        const timer = window.setInterval(() => setNow(Date.now()), 500)
        return () => window.clearInterval(timer)
      }, [hasRunningToast])

      React.useEffect(() => {
        if (open) {
          wasOpen.current = true
          firstItemRef.current?.focus()
          return
        }
        setConfirmId(null)
        if (!wasOpen.current) return
        wasOpen.current = false
        if (pillRef.current?.isConnected === true) pillRef.current.focus()
      }, [open])

      React.useEffect(() => {
        if (confirmId !== null) confirmYesRef.current?.focus()
      }, [confirmId])

      React.useEffect(() => {
        if (!open) return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          if (confirmId !== null) {
            const trigger = itemDelRefs.current.get(confirmId)
            setConfirmId(null)
            window.requestAnimationFrame(() => {
              if (trigger?.isConnected === true) trigger.focus()
            })
            return
          }
          setOpen(false)
        }
        const onDown = (event) => {
          if (panelRef.current?.contains(event.target)) return
          if (pillRef.current?.contains(event.target)) return
          setOpen(false)
        }
        document.addEventListener('keydown', onKey)
        document.addEventListener('pointerdown', onDown, true)
        return () => {
          document.removeEventListener('keydown', onKey)
          document.removeEventListener('pointerdown', onDown, true)
        }
      }, [open, confirmId])

      function nextToastId() {
        seq.current += 1
        return `qb-toast-${seq.current}`
      }

      function pushToast(toast) {
        setToasts((prev) => [...prev, toast].slice(-4))
      }

      function updateToast(id, patch) {
        setToasts((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
      }

      function removeToast(id) {
        setToasts((prev) => prev.filter((item) => item.id !== id))
      }

      async function sendPrompt(button) {
        setOpen(false)
        try {
          await runInstruction(sessionId, button.instruction)
          pushToast({ id: nextToastId(), kind: 'sent', label: button.label, expiresAt: Date.now() + SENT_MS })
        } catch (cause) {
          console.warn('[quick-buttons] could not send instruction:', cause)
          pushToast({ id: nextToastId(), kind: 'error', label: button.label, text: t('error.send'), expiresAt: Date.now() + TOAST_MS })
        }
      }

      async function runCommand(button) {
        if (runningId !== null) return
        setOpen(false)
        setRunningId(button.id)
        const id = nextToastId()
        pushToast({ id, kind: 'running', label: button.label, command: button.command, startedAt: Date.now(), expiresAt: null })
        try {
          const response = await fetch(RUN_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: button.id, sessionId }),
          })
          const payload = await response.json().catch(() => null)
          if (response.status === 409) {
            updateToast(id, { kind: 'error', text: t('error.session'), expiresAt: Date.now() + TOAST_MS })
            setRunningId(null)
            return
          }
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.error ?? `HTTP ${response.status}`)
          }
          updateToast(id, { kind: 'result', run: payload.run, expiresAt: Date.now() + TOAST_MS })
        } catch (cause) {
          console.warn('[quick-buttons] command failed:', cause)
          const detail =
            cause instanceof Error && cause.message.length > 0 && !cause.message.startsWith('HTTP ')
              ? ` (${cause.message})`
              : ''
          updateToast(id, { kind: 'error', text: `${t('error.run')}${detail}`, expiresAt: Date.now() + TOAST_MS })
        } finally {
          setRunningId(null)
        }
      }

      async function removeButton(button) {
        setBusyId(button.id)
        try {
          const response = await fetch(DELETE_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: button.id, sessionId }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.error ?? `HTTP ${response.status}`)
          }
          revision.current = ''
          const next = Array.isArray(payload.buttons) ? payload.buttons : []
          setButtons(next)
          setConfirmId(null)
          if (next.length === 0) {
            setOpen(false)
            window.requestAnimationFrame(() => {
              const composer = document.querySelector(
                '[data-slot="conversation.composer"] [contenteditable="true"], [data-slot="conversation.composer"] textarea',
              )
              if (composer instanceof HTMLElement) composer.focus()
            })
          } else {
            window.requestAnimationFrame(() => firstItemRef.current?.focus())
          }
        } catch (cause) {
          console.warn('[quick-buttons] could not delete button:', cause)
          pushToast({ id: nextToastId(), kind: 'error', label: button.label, text: t('error.delete'), expiresAt: Date.now() + TOAST_MS })
        } finally {
          setBusyId(null)
        }
      }

      function renderItem(button, index) {
        const isBash = button.kind === 'bash'
        if (confirmId === button.id) {
          const question = t('delete.confirm', { label: button.label })
          return h(
            'div',
            {
              className: 'dsh-qb-confirm',
              key: button.id,
              role: 'group',
              'aria-label': question,
              title: t('delete.scope'),
            },
            h('span', { className: 'dsh-qb-confirm-ask' }, question),
            h(
              'button',
              {
                type: 'button',
                ref: confirmYesRef,
                className: 'dsh-qb-confirm-yes',
                disabled: busyId === button.id,
                onClick: () => void removeButton(button),
              },
              t('delete.yes'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-qb-confirm-no',
                onClick: () => {
                  const trigger = itemDelRefs.current.get(button.id)
                  setConfirmId(null)
                  window.requestAnimationFrame(() => {
                    if (trigger?.isConnected === true) trigger.focus()
                  })
                },
              },
              t('delete.no'),
            ),
          )
        }
        const title = isBash
          ? `${button.label}\n${t('run.command.title', { command: button.command })}`
          : t('run.title', { label: button.label, instruction: button.instruction })
        return h(
          'div',
          { className: 'dsh-qb-item', key: button.id },
          h(
            'button',
            {
              type: 'button',
              ref: index === 0 ? firstItemRef : undefined,
              className: 'dsh-qb-item-run',
              title,
              'aria-label': isBash
                ? `${t('run.command.aria', { label: button.label })}: ${button.command}`
                : t('run.aria', { label: button.label }),
              'aria-disabled': isBash && runningId !== null,
              onClick: isBash ? () => { if (runningId === null) void runCommand(button) } : () => void sendPrompt(button),
            },
            h(
              'span',
              { className: 'dsh-qb-item-label' },
              isBash
                ? [h('span', { className: 'dsh-qb-kind', key: 'kind', 'aria-hidden': true }, '$'), button.label]
                : button.label,
            ),
            h('span', { className: 'dsh-qb-item-sub' }, isBash ? button.command : button.instruction),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dsh-qb-item-del',
              ref: (element) => {
                if (element !== null) itemDelRefs.current.set(button.id, element)
                else itemDelRefs.current.delete(button.id)
              },
              title: t('delete.title'),
              'aria-label': t('delete.aria', { label: button.label }),
              disabled: busyId === button.id,
              onClick: () => setConfirmId(button.id),
            },
            '×',
          ),
        )
      }

      function renderToast(toast) {
        const pause = () =>
          setToasts((prev) =>
            prev.map((item) =>
              item.id === toast.id && item.expiresAt !== null && item.expiresAt !== undefined
                ? { ...item, remaining: Math.max(0, item.expiresAt - Date.now()), expiresAt: null }
                : item,
            ),
          )
        const resume = () =>
          setToasts((prev) =>
            prev.map((item) =>
              item.id === toast.id && item.remaining !== null && item.remaining !== undefined
                ? { ...item, expiresAt: Date.now() + item.remaining, remaining: null }
                : item,
            ),
          )
        let title = ''
        let state = ''
        let stateBad = false
        let duration = ''
        let command = ''
        let output = ''
        let note = null
        if (toast.kind === 'sent') {
          title = t('sent', { label: toast.label })
        } else if (toast.kind === 'running') {
          title = t('bash.running', { label: toast.label })
          state = t('bash.duration', { seconds: Math.max(0, Math.round((now - toast.startedAt) / 1000)) })
          command = toast.command
        } else if (toast.kind === 'result') {
          const run = toast.run
          const sandbox = run.sandbox
          title = toast.label
          stateBad =
            sandbox?.denied === true ||
            sandbox?.runnerFailed === true ||
            run.timedOut === true ||
            run.signal !== null ||
            (run.exitCode !== null && run.exitCode !== 0)
          state =
            sandbox?.denied === true
              ? t('bash.sandboxDenied')
              : sandbox?.runnerFailed === true
                ? t('bash.sandboxRunnerFailed')
                : run.timedOut === true
                  ? t('bash.timedOut')
                  : run.signal !== null
                    ? t('bash.signal', { signal: run.signal })
                    : run.exitCode === 0
                      ? t('bash.done')
                      : t('bash.exit', { code: run.exitCode === null ? '?' : run.exitCode })
          duration = t('bash.duration', { seconds: (run.durationMs / 1000).toFixed(1) })
          command = run.command
          const combined = [run.stdout, run.stderr.length > 0 ? `[stderr]\n${run.stderr}` : '']
            .filter((part) => part.length > 0)
            .join('\n')
          output = combined.length > 0 ? combined : t('bash.output.empty')
          note = run.truncated.stdout || run.truncated.stderr ? t('bash.truncated') : null
        } else {
          title = toast.label
          state = toast.text
          stateBad = true
        }
        const ariaLabel =
          toast.kind === 'sent'
            ? t('sent', { label: toast.label })
            : toast.kind === 'error'
              ? toast.text
              : t('bash.panel.aria', { label: toast.label })
        return h(
          'div',
          {
            className: 'dsh-qb-toast',
            key: toast.id,
            onMouseEnter: pause,
            onMouseLeave: resume,
            onFocus: pause,
            onBlur: resume,
            'aria-label': ariaLabel,
          },
          h(
            'div',
            { className: 'dsh-qb-toast-head' },
            h('span', { className: 'dsh-qb-toast-title' }, title),
            state === ''
              ? null
              : h(
                  'span',
                  {
                    className: stateBad
                      ? 'dsh-qb-toast-state dsh-qb-bad'
                      : toast.kind === 'running'
                        ? 'dsh-qb-toast-state dsh-qb-neutral'
                        : 'dsh-qb-toast-state',
                  },
                  state,
                ),
            duration === '' ? null : h('span', { className: 'dsh-qb-toast-time', 'aria-hidden': true }, duration),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-qb-toast-close',
                title: t('toast.close'),
                'aria-label': t('toast.close'),
                onClick: () => removeToast(toast.id),
              },
              '×',
            ),
          ),
          command === '' ? null : h('div', { className: 'dsh-qb-toast-cmd' }, `$ ${command}`),
          output === '' ? null : h('pre', { className: 'dsh-qb-toast-output', tabIndex: 0, 'aria-label': t('bash.output.aria') }, output),
          note === null ? null : h('div', { className: 'dsh-qb-toast-note' }, note),
        )
      }

      if (sessionId === null) return null

      const pill =
        open || buttons.length === 0
          ? null
          : h(
              'button',
              {
                type: 'button',
                ref: pillRef,
                className: 'dsh-qb-pill',
                'aria-label': t('pill.aria', { count: buttons.length }),
                onClick: () => setOpen(true),
              },
              h(
                'span',
                { className: 'dsh-qb-pill-glyph', 'aria-hidden': true },
                h(
                  'svg',
                  { width: 14, height: 14, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false' },
                  h('path', { d: 'M13 2 4 14h6l-1 8 9-12h-6l1-8Z', fill: 'currentColor' }),
                ),
              ),
              h('span', { className: 'dsh-qb-pill-count' }, buttons.length),
            )

      const panel = !open
        ? null
        : h(
            'div',
            {
              className: 'dsh-qb-panel',
              ref: panelRef,
              role: 'group',
              'aria-label': t('panel.title'),
            },
            h(
              'div',
              { className: 'dsh-qb-panel-head' },
              h('span', { className: 'dsh-qb-panel-title' }, t('panel.title')),
              h('span', { className: 'dsh-qb-panel-sub' }, t('panel.sub')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-qb-icon',
                  title: t('panel.close'),
                  'aria-label': t('panel.close'),
                  onClick: () => setOpen(false),
                },
                '×',
              ),
            ),
            h(
              'div',
              { className: 'dsh-qb-panel-body' },
              buttons.length === 0
                ? h('div', { className: 'dsh-qb-empty' }, t('panel.empty'))
                : buttons.map(renderItem),
            ),
          )

      const toastStack =
        toasts.length === 0
          ? null
          : h(
              'div',
              { className: 'dsh-qb-toasts', role: 'status', 'aria-live': 'polite' },
              toasts.map(renderToast),
            )

      return h(React.Fragment, null, h('style', { key: 'style' }, CSS), pill, panel, toastStack)
    }

    /* ----------------------------------------------------------------- plugin */

    return {
      inject: ['slots', 'sessions', 'locale'],
      apply(ctx) {
        const sessions = ctx.sessions
        const runInstruction = (sessionId, text) =>
          sessions.using(sessionId, { source: 'gateway' }, async (reference) => {
            const result = await reference.binding.session.prompt([{ type: 'text', text }], 'queue')
            if (result.ok !== true) throw new Error(result.error?.message ?? 'prompt rejected')
          })

        ctx.effect(
          () => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }),
          'quick-buttons: dictionaries',
        )

        // The composer slot is session-scoped; this bridge only publishes the
        // open conversation to the frame-wide widget and renders nothing.
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.dock',
              id: 'quick-buttons-session',
              order: 40,
              locale: NS,
              inject: (sessionId) => ({ sessionId }),
            },
            SessionBridge,
          ),
        )

        const Widget = (props) => h(FloatingWidget, { ...props, runInstruction })
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'quick-buttons-widget', order: 60, locale: NS }, Widget),
        )
      },
    }
  },
})
