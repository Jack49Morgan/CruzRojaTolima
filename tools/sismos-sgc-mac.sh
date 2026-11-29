#!/bin/bash
# SAT Tolima: instala en un Mac (en Colombia) la tarea que cada 10 minutos lee el feed de sismos del SGC y lo envía
# a la función sismos-sgc de Supabase. El SGC responde 403 a los servidores en la nube (GitHub, Supabase), pero no a
# una conexión normal en Colombia. Uso, una sola vez, en Terminal:
#     bash sismos-sgc-mac.sh <clave>          (la clave: select token from public.sismos_sgc_config;)
# Quitarla:  bash sismos-sgc-mac.sh --quitar
# Funciona mientras el Mac esté encendido y despierto; al volver, se pone al día (el feed trae 5 días).
set -euo pipefail
DIR="$HOME/Library/Application Support/SAT-Tolima"
PLIST="$HOME/Library/LaunchAgents/co.sattolima.sismos-sgc.plist"
FN="https://hxwntvubhxahzsfhxgav.supabase.co/functions/v1/sismos-sgc"
if [ "${1:-}" = "--quitar" ]; then
  launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
  rm -f "$PLIST" "$DIR/enviar-sismos-sgc.sh" "$DIR/sismos-sgc.token"; echo "Tarea quitada."; exit 0
fi
TOKEN="${1:-}"
[ -n "$TOKEN" ] || { echo "Falta la clave: bash $0 <clave>"; exit 1; }
mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
printf '%s' "$TOKEN" > "$DIR/sismos-sgc.token"; chmod 600 "$DIR/sismos-sgc.token"
cat > "$DIR/enviar-sismos-sgc.sh" <<SCRIPT
#!/bin/bash
# Lee los feeds del SGC y los envía a Supabase. Registro: $DIR/sismos-sgc.log
TOKEN=\$(cat "$DIR/sismos-sgc.token")
for F in five_days_all thirty_days_important sixty_days_4; do
  T=\$(mktemp)
  if curl -fsS -m 60 -o "\$T" "https://archive.sgc.gov.co/feed/v1.0.1/summary/\$F.json"; then
    R=\$(curl -sS -m 60 -X POST "$FN" -H "Content-Type: application/json" -H "x-feed: \$F" -H "x-token: \$TOKEN" --data-binary @"\$T")
    echo "\$(date '+%F %T') \$F: \$R"
  else
    echo "\$(date '+%F %T') \$F: no se pudo leer el SGC"
  fi
  rm -f "\$T"
done >> "$DIR/sismos-sgc.log" 2>&1
tail -n 300 "$DIR/sismos-sgc.log" > "$DIR/sismos-sgc.log.tmp" && mv "$DIR/sismos-sgc.log.tmp" "$DIR/sismos-sgc.log"
SCRIPT
chmod 755 "$DIR/enviar-sismos-sgc.sh"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>co.sattolima.sismos-sgc</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/enviar-sismos-sgc.sh</string></array>
  <key>StartInterval</key><integer>600</integer>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 20
echo "Instalado. Última respuesta:"; tail -n 3 "$DIR/sismos-sgc.log" 2>/dev/null || echo "(todavía sin registro)"
