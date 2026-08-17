-- infra/sql/schema.sql
-- Relational equivalent of backend/db.js (JSON files), used in production
-- via docker-compose / k8s. Spring Boot (or the Node API) reads/writes
-- these tables instead of the JSON files.

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      TEXT UNIQUE NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE problems (
    id                TEXT PRIMARY KEY,           -- slug, e.g. 'two-sum'
    title             TEXT NOT NULL,
    difficulty        TEXT NOT NULL CHECK (difficulty IN ('Easy','Medium','Hard')),
    tags              TEXT[] NOT NULL DEFAULT '{}',
    statement         TEXT NOT NULL,
    time_limit_ms     INTEGER NOT NULL DEFAULT 2000,
    memory_limit_kb   INTEGER NOT NULL DEFAULT 262144,
    starter_code      JSONB NOT NULL DEFAULT '{}', -- {python: "...", cpp: "...", java: "..."}
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE test_cases (
    id                BIGSERIAL PRIMARY KEY,
    problem_id        TEXT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
    idx               INTEGER NOT NULL,            -- order within the problem
    input             TEXT NOT NULL,
    expected_output   TEXT NOT NULL,
    hidden            BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (problem_id, idx)
);

CREATE TABLE submissions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id),
    problem_id        TEXT NOT NULL REFERENCES problems(id),
    contest_id        UUID NULL,
    language          TEXT NOT NULL CHECK (language IN ('python','cpp','java')),
    code              TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'QUEUED', -- QUEUED, RUNNING, JUDGED
    verdict           TEXT NULL,                       -- ACCEPTED, WRONG_ANSWER, ...
    compile_error     TEXT NULL,
    total_time_ms     INTEGER NULL,
    max_memory_kb     INTEGER NULL,
    plagiarism_score  NUMERIC(4,3) NULL,
    plagiarism_flagged BOOLEAN NOT NULL DEFAULT false,
    matched_submission_id UUID NULL REFERENCES submissions(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    judged_at         TIMESTAMPTZ NULL
);

CREATE INDEX idx_submissions_user ON submissions(user_id);
CREATE INDEX idx_submissions_problem ON submissions(problem_id);
CREATE INDEX idx_submissions_contest ON submissions(contest_id);
CREATE INDEX idx_submissions_verdict ON submissions(verdict) WHERE verdict = 'ACCEPTED';

CREATE TABLE submission_results (
    id                BIGSERIAL PRIMARY KEY,
    submission_id     UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    test_case_idx     INTEGER NOT NULL,
    hidden            BOOLEAN NOT NULL DEFAULT false,
    verdict           TEXT NOT NULL,               -- PASS, WRONG_ANSWER, TLE, MLE, RE
    time_ms           INTEGER NOT NULL,
    memory_kb         INTEGER NOT NULL
);

CREATE TABLE contests (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title             TEXT NOT NULL,
    start_time        TIMESTAMPTZ NOT NULL,
    end_time          TIMESTAMPTZ NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE contest_problems (
    contest_id        UUID NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
    problem_id        TEXT NOT NULL REFERENCES problems(id),
    PRIMARY KEY (contest_id, problem_id)
);

CREATE TABLE contest_participants (
    contest_id        UUID NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
    user_id           UUID NOT NULL REFERENCES users(id),
    joined_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (contest_id, user_id)
);

ALTER TABLE submissions
    ADD CONSTRAINT fk_submissions_contest
    FOREIGN KEY (contest_id) REFERENCES contests(id) ON DELETE SET NULL;
