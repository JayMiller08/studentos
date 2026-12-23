-- ============================================================================
-- STAGED MIGRATION — DO NOT AUTO-APPLY UNTIL POST-PIVOT VERIFICATION
--
-- Stage 2 of 2: drops the 30 retired tables, quiz_questions_public view,
-- 12 retired RPCs, retired triggers, and 3 retired storage buckets after
-- migrations 00021 and 00022 have been verified in production and any desired
-- backups/exports have been completed.
--
-- To run later:
--   mv supabase/migrations_staged/00023_drop_retired_schema.sql supabase/migrations/
--   supabase db push
-- ============================================================================

-- 1. Drop views
drop view if exists public.quiz_questions_public cascade;

-- 2. Drop retired triggers on retained/dropped tables
drop trigger if exists assignments_plan_limit on public.assignments;
drop trigger if exists tasks_plan_limit on public.tasks;
drop trigger if exists notes_plan_limit on public.notes;
drop trigger if exists study_resources_plan_limit on public.study_resources;
drop trigger if exists assignments_stamp_submission on public.assignments;

-- 3. Drop retired tables in FK-safe order
drop table if exists public.quiz_answers cascade;
drop table if exists public.quiz_attempts cascade;
drop table if exists public.quiz_questions cascade;
drop table if exists public.quiz_generations cascade;
drop table if exists public.quizzes cascade;
drop table if exists public.study_resources cascade;
drop table if exists public.ai_usage cascade;
drop table if exists public.ai_messages cascade;
drop table if exists public.ai_conversations cascade;
drop table if exists public.note_versions cascade;
drop table if exists public.notes cascade;
drop table if exists public.note_folders cascade;
drop table if exists public.files cascade;
drop table if exists public.study_plans cascade;
drop table if exists public.calendar_events cascade;
drop table if exists public.tasks cascade;
drop table if exists public.assignments cascade;
drop table if exists public.modules cascade;
drop table if exists public.courses cascade;
drop table if exists public.semesters cascade;
drop table if exists public.degrees cascade;
drop table if exists public.universities cascade;
drop table if exists public.quest_catalogue cascade;
drop table if exists public.budgets cascade;
drop table if exists public.transactions cascade;
drop table if exists public.goals cascade;
drop table if exists public.analytics_events cascade;
drop table if exists public.feature_flags cascade;
drop table if exists public.announcements cascade;
drop table if exists public.support_tickets cascade;
drop table if exists public.subscriptions cascade;

-- 4. Drop retired RPCs / helper functions
drop function if exists public.enforce_plan_limit() cascade;
drop function if exists public.quest_week(uuid) cascade;
drop function if exists public.quest_rotation(integer, integer) cascade;
drop function if exists public.quest_progress(uuid, text, timestamptz, timestamptz) cascade;
drop function if exists public.quest_board() cascade;
drop function if exists public.claim_quest(text) cascade;
drop function if exists public.storage_paths_owned(uuid, text[]) cascade;
drop function if exists public.enforce_resource_limit() cascade;
drop function if exists public.ai_quiz_allowance(text) cascade;
drop function if exists public.begin_quiz_generation(uuid, uuid, text, jsonb) cascade;
drop function if exists public.begin_outline(uuid, uuid) cascade;
drop function if exists public.stamp_assignment_submission() cascade;

-- 5. Remove retired XP events and badges
delete from public.xp_rewards
 where event in ('task_completed', 'note_created', 'assignment_created', 'assignment_submitted');

delete from public.badges
 where id in ('first-assignment', 'first-submission', 'note-taker', 'early-bird');

-- 6. Drop retired academic FK columns on study_sessions
alter table public.study_sessions
  drop column if exists module_id,
  drop column if exists assignment_id;

-- 7. Remove retired storage buckets (delete objects in Dashboard/CLI first if non-empty)
delete from storage.buckets where id in ('attachments', 'note-images', 'study-resources');

-- 8. Tighten notifications.kind constraint once legacy rows are cleared
delete from public.notifications where kind in ('assignment_due', 'exam', 'budget');
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('habit', 'study', 'streak', 'squad', 'achievement', 'system'));
