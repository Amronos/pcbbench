set -e

bun run test:anti-slop
bun test ./bench --pass-with-no-tests

shopt -s nullglob
for dir in tools/*/; do
  tests=("$dir"test_*.py)
  if (( ${#tests[@]} )); then
    python3 -B -m unittest discover -s "$dir"
  fi
done
