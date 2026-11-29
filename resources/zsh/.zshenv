# Bertfinity: lädt die Einstellungen des Nutzers und merkt sich deren Ordner.
BF_ZDOTDIR="$ZDOTDIR"
if [[ -n "$BERTFINITY_USER_ZDOTDIR" ]]; then ZDOTDIR="$BERTFINITY_USER_ZDOTDIR"; else ZDOTDIR="$HOME"; fi
[[ -f "$ZDOTDIR/.zshenv" ]] && . "$ZDOTDIR/.zshenv"
BF_USER_ZDOTDIR="${ZDOTDIR:-$HOME}"
ZDOTDIR="$BF_ZDOTDIR"
