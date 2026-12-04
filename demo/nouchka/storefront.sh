#!/bin/sh
# Creates the Nouchka storefront repository, with its history, in a new directory.
# Usage: storefront.sh [target-dir]    (default: $HOME/nouchka-storefront)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
template="$here/storefront"
target=${1:-$HOME/nouchka-storefront}

if [ -e "$target" ]; then
  echo "storefront.sh: $target already exists, nothing was changed." >&2
  echo "Reset it with: git -C \"$target\" reset --hard demo-start && git -C \"$target\" clean -fd" >&2
  exit 1
fi

mkdir -p "$target"
target=$(cd "$target" && pwd)

ADA_NAME="Ada Lovelace"
ADA_EMAIL="ada.lovelace@nouchka.com"
EVARISTE_NAME="Évariste Galois"
EVARISTE_EMAIL="evariste.galois@nouchka.com"

# copy <path>...: bring files of the template into the repository.
copy() {
  for f in "$@"; do
    mkdir -p "$target/$(dirname "$f")"
    cp "$template/$f" "$target/$f"
  done
}

# commit <name> <email> <date> <message>: fixed identity, no signing, no hooks.
commit() (
  export GIT_AUTHOR_NAME=$1 GIT_AUTHOR_EMAIL=$2 GIT_AUTHOR_DATE=$3
  export GIT_COMMITTER_NAME=$1 GIT_COMMITTER_EMAIL=$2 GIT_COMMITTER_DATE=$3
  git -c commit.gpgsign=false -c core.hooksPath=/dev/null commit -q -m "$4"
)

cd "$target"
git init -q -b main

# 1. Scaffold. The payload only knows the legacy checkout field at this point.
copy package.json tsconfig.json .gitignore README.md src/checkout/types.ts
sed -e '/VAT ID entered by a business buyer/,/buyer_vat_id/d' \
  -e 's|/\*\* @deprecated .*|/** VAT ID entered by a business customer at checkout. */|' \
  "$template/src/checkout/types.ts" >src/checkout/types.ts
git add package.json tsconfig.json .gitignore README.md src/checkout/types.ts
commit "$EVARISTE_NAME" "$EVARISTE_EMAIL" "2026-10-20T10:42:00+0200" \
  "Scaffold the storefront service and the checkout payload types"

# 2. VAT rules and totals, tested for consumers and exports only.
copy src/checkout/vat-id.ts src/checkout/vat.ts src/checkout/totals.ts \
  src/checkout/totals.test.ts src/checkout/vat.test.ts
sed -e '/^describe(.vatRateFor, business buyers/,$d' \
  "$template/src/checkout/vat.test.ts" >src/checkout/vat.test.ts
git add src/checkout
commit "$ADA_NAME" "$ADA_EMAIL" "2026-11-03T15:10:00+0100" \
  "Add VAT rules and order totals"

# 3. New Shopify checkout: the payload gets its own VAT ID field.
copy src/checkout/types.ts
git add src/checkout/types.ts
commit "$EVARISTE_NAME" "$EVARISTE_EMAIL" "2026-11-17T11:25:00+0100" \
  "Switch checkout payload to the new Shopify checkout"

# 4. Ada's reproduction of NOU-139, the last commit before her leave.
copy src/checkout/vat.test.ts
git add src/checkout/vat.test.ts
commit "$ADA_NAME" "$ADA_EMAIL" "2026-11-28T17:48:00+0100" \
  "test(vat): reproduce NOU-139 with DE and IT VAT IDs"

git tag demo-start

echo "Created $target ($(git rev-list --count HEAD) commits, tagged demo-start)."
echo "Reset it between takes with:"
echo "  git -C \"$target\" reset --hard demo-start && git -C \"$target\" clean -fd"
