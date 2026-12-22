set -e

bun run test:anti-slop
bun test ./bench ./site/src
