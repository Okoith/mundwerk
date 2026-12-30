# Migrations

Run in order at every start, each in its own transaction. File names look like
`001-users.sql`, numbered without gaps. An applied file must never be changed, the
server refuses to start if it was. Add a new one instead.

Do not write `BEGIN` or `COMMIT` in here. Foreign keys are off while a migration runs
and are checked before the commit.

There are no tables yet, the first ones arrive with step 1.2.
