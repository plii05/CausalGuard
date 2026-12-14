CREATE TABLE assignments (
    user_id INTEGER PRIMARY KEY, arm INTEGER NOT NULL CHECK (arm IN (0,1)),
    assigned_at INTEGER NOT NULL
);
CREATE TABLE events (
    user_id INTEGER NOT NULL REFERENCES assignments(user_id),
    event_name TEXT NOT NULL, ts INTEGER NOT NULL
);
INSERT INTO assignments VALUES
    (1,0,100), (2,0,100), (3,0,100), (4,1,100), (5,1,100), (6,1,100), (7,1,101);
INSERT INTO events VALUES
    (1,'view',100), (1,'click',120), (1,'click',120), (1,'purchase',150),
    (2,'click',102), (2,'view',103), (2,'purchase',110),
    -- User 3 never returns. User 4 purchases exactly at the exclusive end.
    (4,'view',120), (4,'click',150), (4,'purchase',604900),
    (5,'view',90), (5,'click',120), (5,'purchase',130),
    (6,'view',102), (6,'click',102), (6,'click',114), (6,'purchase',160),
    (7,'view',102), (7,'click',120), (7,'purchase',140);
