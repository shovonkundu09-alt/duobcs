# DuoBCS setup
1. supabase.com: create a project. SQL Editor: paste all of schema.sql and run once.
2. Authentication: turn OFF new user sign-ups. Add both users (email + password, auto-confirm).
3. SQL Editor, once per person:
   insert into members select id,'Name' from auth.users where email='you@example.com';
4. Put the Project URL and anon/publishable key in config.js.
5. Test locally: `python3 -m http.server 8000` in this folder, open http://localhost:8000
6. GitHub: new repo, upload index.html, app.js, config.js. Settings > Pages > Deploy from branch.
7. Import sample-pack.json, start a Short exam with "Allow a partial exam" ticked.

Backup: Reader > Download JSON backup (do it weekly). It restores packs via Import, NOT exam history or flags.
Streak: both submit an exam each Dhaka day; one missed day is forgiven per 7 days.
