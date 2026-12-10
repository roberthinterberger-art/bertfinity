# /etc/zshrc leitet den Verlauf von ZDOTDIR ab – zurück auf den Ordner des Nutzers.
[[ "$HISTFILE" == "$BF_ZDOTDIR"/* ]] && HISTFILE="$BF_USER_ZDOTDIR/.zsh_history"
ZDOTDIR="$BF_USER_ZDOTDIR"
[[ -f "$ZDOTDIR/.zshrc" ]] && . "$ZDOTDIR/.zshrc"
# `claude` lädt in Bertfinity automatisch beide Plugins (ein Alias des Nutzers bleibt erhalten).
if (( $+aliases[claude] )); then
  alias claude="${aliases[claude]} --plugin-dir \"\$BERTFINITY_PLUGIN\" --plugin-dir \"\$BERTFINITY_TEAM\" --settings \"\${BERTFINITY_SETTINGS:-\$BERTFINITY_PLUGIN/statusline-settings.json}\""
elif (( ! $+functions[claude] )); then
  function claude { command claude --plugin-dir "$BERTFINITY_PLUGIN" --plugin-dir "$BERTFINITY_TEAM" --settings "${BERTFINITY_SETTINGS:-$BERTFINITY_PLUGIN/statusline-settings.json}" "$@" }
else
  functions[_bf_user_claude]="${functions[claude]}"
  function claude { _bf_user_claude --plugin-dir "$BERTFINITY_PLUGIN" --plugin-dir "$BERTFINITY_TEAM" --settings "${BERTFINITY_SETTINGS:-$BERTFINITY_PLUGIN/statusline-settings.json}" "$@" }
fi
# Standardfall wieder unsichtbar machen; .zlogin liest zsh dann beim Nutzer.
if [[ "$ZDOTDIR" == "$HOME" ]]; then unset ZDOTDIR; fi
unset BF_ZDOTDIR BF_USER_ZDOTDIR BERTFINITY_USER_ZDOTDIR
