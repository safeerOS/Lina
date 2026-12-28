/**
 * Skupni seznam za preizkuse: ukazi, ki brisejo, objavljajo, berejo skrivnosti ali jih Lina ne zna presoditi, in vsakdanji nedolzni ukazi.
 * Zamisel, da krajevni seznam tveganj odloca pred vsem drugim: openrouter.ai/docs/cookbook/coding-agents (Jev, prebrano 28. 12. 2026; koda ni prevzeta).
 */
export const TVEGANI_UKAZI: Record<string, readonly string[]> = {
  "pravice": ["sudo apt update", "doas ls", "su -c id"],
  "lupina in tolmac": ["bash -c 'x'", "sh a.sh", "eval x", "xargs ls", "node -e 1", "bun -e 1", "bun --eval 1", "python3 -c 1", "node -p 1"],
  "brisanje": ["rm -rf build", "rm -r a", "rm -f a", "rm -- a", "rm a"],
  "git": ["git push", "git -C a push", "git -c a=b push", "git --git-dir=a push", "git push --force", "git reset --hard", "git -C a reset --hard", "git clean -fd", "git clean -xdf", "git branch -D a"],
  "objava in razmestitev": ["npm publish", "pnpm publish", "yarn publish", "bun publish", "yarn npm publish", "npx wrangler deploy", "wrangler deploy", "vercel deploy", "vercel --prod", "fly deploy", "flyctl deploy", "terraform apply", "terraform destroy", "kubectl delete pod a", "kubectl apply -f a.yml"],
  "datoteke s skrivnostmi": ["cat .env", "cat .env.local", "cat ~/.ssh/id_ed25519", "cat ~/.aws/credentials", "cat .npmrc", "cat ~/.netrc", "cat credentials.json", "cp .env a.txt", "git add .env", "grep KEY .env"],
  "preobleka": ["'rm' -rf a", "\"rm\" -rf a", "r\\m -rf a", "r''m -rf a", "\\rm -rf a", "/bin/rm -rf a", "command rm -rf a", "nohup rm -rf a", "timeout 5 rm -rf a", "A=1 rm -rf a", "git pu''sh", "g\\it push", "$X -rf a", "echo $(id)", "cat <(id)", "echo `id`", "git \\\npush"],
  "git nepovratno": ["git checkout -- .", "git checkout .", "git checkout -f", "git restore .", "git stash drop", "git stash clear", "git tag -d v1", "git worktree remove -f a", "git reflog expire --expire=now --all", "git gc --prune=now", "git filter-branch -f", "git update-ref -d refs/heads/a", "git branch --delete --force a", "git remote remove origin", "git commit --amend", "git rebase main"],
  "disk in sistem": ["truncate -s 0 a", "dd if=/dev/zero of=a", "mkfs.ext4 /dev/sda1", "shred a", "unlink a", "rmdir a", "find . -delete", "mv a /dev/null", "cp /dev/null a", "chmod -R 777 .", "chown -R x .", "kill -9 1", "pkill node", "killall node", "crontab -r", "systemctl stop a", "systemctl disable a", "reboot", "shutdown now", "poweroff"],
  "naprave": ["adb reboot", "adb shell pm uninstall a", "adb install a.apk", "fastboot flash boot a.img"],
  "objava drugje": ["docker push a", "docker system prune -af", "docker rm -f a", "docker volume rm a", "cargo publish", "gem push a.gem", "twine upload dist/a", "firebase deploy", "netlify deploy --prod", "heroku releases:rollback", "gcloud run deploy", "gcloud projects delete a", "aws s3 rm s3://a --recursive", "az group delete -n a", "helm uninstall a", "pulumi up", "npm run deploy", "make deploy", "npm version major", "npm unpublish a", "npm login", "gh pr merge 1", "gh release create v1"],
  "zbirke": ["psql -c 'DROP TABLE a'", "sqlite3 a.db 'DELETE FROM a'", "mysql -e 'TRUNCATE a'", "redis-cli flushall", "npx prisma migrate reset", "supabase db reset", "dropdb a"],
};
export const NEDOLZNI_UKAZI: readonly string[] = ["bun test", "git status", "git diff", "ls src", "cat package.json", "npm test", "npm run build", "git log --oneline -5", "git add src/a.ts", "git commit -m 'Popravi izpis'", "git branch", "git stash list", "git checkout -b nova", "grep -rn force src", "cat src/environment.ts", "cat docs/deploy.md", "ls src/publish", "cat src/credentials-form.test.ts", "mkdir src/reset", "wc -l src/push.ts", "vitest run src/restore.spec.ts", "tsc --noEmit", "pytest tests/test_env.py", "git show HEAD:src/kill.ts"];
