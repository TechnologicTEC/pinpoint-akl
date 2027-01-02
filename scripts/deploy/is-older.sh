#!/usr/bin/env bash
# Usage: is-older.sh <commit to deploy> <live commit>
#
# Succeeds when the live site was built from a commit that came after this one, so that deploying
# this one would take the site back. Anything that cannot be told counts as no: the live commit comes
# from the site, which may have answered with nothing or with a page.
set -euo pipefail

commit=$1
live=$2

[[ $live =~ ^[0-9a-f]{40}$ && $live != "$commit" ]] || exit 1
git merge-base --is-ancestor "$commit" "$live" 2> /dev/null || exit 1
