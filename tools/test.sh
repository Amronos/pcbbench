set -e

bun run test:anti-slop
bun test ./bench

for dir in tools/layout tools/revision; do
  python3 -B -m unittest discover -s "$dir"
done
