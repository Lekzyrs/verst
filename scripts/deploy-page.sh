#!/usr/bin/env bash
# Выкладка самостоятельной страницы «Верст»: dist/index.html -> netcup:/var/www/verst/index.html,
# её отдаёт https://lekzyrs.com/verst/. Бандл и шрифт выкладывает scripts/deploy.sh, этот скрипт их не трогает.
# На сервере пишется ровно один файл (через временный рядом и mv), ничего не удаляется.
#
# Запуск: bash scripts/deploy-page.sh [--dry-run]
set -euo pipefail
export LC_ALL=C
cd "$(dirname "$0")/.."

readonly HOST=netcup
readonly DEST=/var/www/verst/index.html
readonly URL=https://lekzyrs.com/verst/
die() { echo "ABORT: $*" >&2; exit 1; }

case "${1:-}" in
  "") DRY=0 ;;
  --dry-run) DRY=1 ;;
  *) echo "usage: $0 [--dry-run]" >&2; exit 2 ;;
esac

node scripts/page.mjs
[ -s dist/index.html ] || die "dist/index.html пуст"

# Страница ссылается на бандл по имени с хэшем: он уже должен лежать на сервере.
bundle=$(grep -o 'verst-[0-9a-f]\{10\}\.js' dist/index.html | head -1)
[ -n "$bundle" ] || die "в dist/index.html нет имени бандла"
code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "${URL}assets/${bundle}")
[ "$code" = 200 ] || die "бандл ${bundle} на сервере отвечает ${code}: сначала npm run deploy"

local_sum=$(shasum -a 256 dist/index.html | awk '{print $1}')
remote_sum=$(ssh "$HOST" "sudo -n sh -c 'test -f $DEST && sha256sum $DEST || true'" | awk '{print $1}')
echo "локально: $local_sum"
echo "на сервере: ${remote_sum:-нет файла}"
if [ "$local_sum" = "$remote_sum" ]; then
  echo "страница на сервере уже такая же, отправлять нечего"
  exit 0
fi
if [ "$DRY" = 1 ]; then
  echo "пробный запуск: был бы отправлен 1 файл в $DEST"
  exit 0
fi

ssh "$HOST" "sudo -n sh -c 'umask 022 && cat > $DEST.new && chmod 644 $DEST.new && mv -f $DEST.new $DEST'" < dist/index.html

remote_sum=$(ssh "$HOST" "sudo -n sha256sum $DEST" | awk '{print $1}')
[ "$local_sum" = "$remote_sum" ] || die "после отправки хэш на сервере другой: $remote_sum"
live_sum=$(curl -s -m 20 "$URL" | shasum -a 256 | awk '{print $1}')
[ "$local_sum" = "$live_sum" ] || die "$URL отдаёт другое содержимое: $live_sum"
echo "выложено: $URL"
