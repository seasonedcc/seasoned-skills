---
'seasoned-skills': patch
---

A database in the provisioning table can now declare `directories`: folders on
your machine that hold its files outside Postgres, such as development uploads
kept in a folder named after the database. Each path starts with `/` or `~/`,
has no `.` or `..` in it, and writes `{database}` where the database's name
goes, for example
`directories: ['~/.example/uploads/{database}']`.

Those folders now move with their database. Under `templateCaching`, the folder
the seed fills while the template is built becomes the template's folder, every
lane copied from the template gets its own copy, and a rebuilt template
replaces its folder along with its data. A lane that has to be rebuilt from
scratch starts from an empty folder. Teardown removes the lane's folder and
those of its derived databases, and leaves the template's and every other
lane's alone. Before this, a lane copied from the template looked in a folder
nobody had filled, so every seeded file was missing, and teardown left the
lane's folder behind.

Declaring `directories` on a seeded database, or changing them, rebuilds its
template once, on the next provision, so the template's folder holds what the
seed wrote. A lane you provisioned before adding the key keeps missing its
files until you tear it down and provision it again.
