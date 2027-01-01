create table members(user_id uuid primary key references auth.users, name text not null);
create table packs(pack_id text primary key, d date not null, data jsonb not null, by_user uuid);
create table mcqs(id bigserial primary key, pack_id text references packs, k text, subject text, topic text,
 q jsonb, answer text check(answer in ('A','B','C','D')), flagged boolean default false, unique(pack_id,k));
create table exams(id bigserial primary key, uid uuid, type text, qids bigint[], grp uuid default gen_random_uuid(),
 answers jsonb default '{}', done boolean default false, correct int, wrong int, score numeric,
 started timestamptz default now(), submitted timestamptz, unique(uid,grp));
alter table members enable row level security; alter table packs enable row level security;
alter table mcqs enable row level security; alter table exams enable row level security;

create function chk() returns void language plpgsql security definer set search_path=public as $$
begin if not exists(select 1 from members where user_id=auth.uid()) then raise 'Not a member'; end if; end $$;

create function import_pack(p jsonb) returns text language plpgsql security definer set search_path=public as $$
declare m jsonb; old jsonb; dt date := to_date(p->>'date','DD/MM/YYYY');
begin perform chk();
 select data into old from packs where pack_id=p->>'pack_id';
 if old = p then return 'Already imported'; end if;
 if old is not null then raise 'pack_id already used with different content'; end if;
 insert into packs values(p->>'pack_id',dt,p,auth.uid());
 for m in select * from jsonb_array_elements(p->'mcqs') loop
  insert into mcqs(pack_id,k,subject,topic,q,answer) values(p->>'pack_id',m->>'id',m->>'subject',m->>'topic',m,m->>'answer');
 end loop;
 return 'Imported'; end $$;

create function start_exam(p_type text,p_subject text,p_topic text,p_partial boolean) returns bigint language plpgsql security definer set search_path=public as $$
declare r record; ids bigint[]:='{}'; got bigint[]; short text:=''; n bigint;
begin perform chk();
 for r in select * from (values ('বাংলা',30),('ইংরেজি',30),('বাংলাদেশ বিষয়াবলি',25),('আন্তর্জাতিক বিষয়াবলি',25),('গাণিতিক যুক্তি',20),
  ('সাধারণ বিজ্ঞান',15),('কম্পিউটার ও তথ্য প্রযুক্তি',15),('মানসিক দক্ষতা',15),('নৈতিকতা, মূল্যবোধ ও সু-শাসন',15),('ভূগোল, পরিবেশ ও দুর্যোগ ব্যবস্থাপনা',10)) v(s,w)
  where p_type='mock' or s=p_subject loop
  n := case p_type when 'short' then 10 when 'long' then 30 else r.w end;
  got := array(select id from mcqs where subject=r.s and not flagged and (p_type='mock' or coalesce(p_topic,'')='' or topic=p_topic) order by random() limit n);
  if cardinality(got)<n then short := short||r.s||': '||cardinality(got)||'/'||n||'; '; end if;
  ids := ids||got;
 end loop;
 if cardinality(ids)=0 then raise 'No questions available'; end if;
 if short<>'' and not p_partial then raise 'Not enough questions. %',short; end if;
 insert into exams(uid,type,qids) values(auth.uid(),p_type,ids) returning id into n;
 return n; end $$;

create function join_exam(p_grp uuid) returns bigint language plpgsql security definer set search_path=public as $$
declare n bigint;
begin perform chk();
 insert into exams(uid,type,qids,grp) select auth.uid(),type,qids,grp from exams where grp=p_grp limit 1 on conflict(uid,grp) do nothing;
 select id into n from exams where uid=auth.uid() and grp=p_grp; return n; end $$;

create function grade(p_id bigint) returns void language sql security definer set search_path=public as $$
 update exams e set correct=s.c, wrong=s.w, score=s.c-0.5*s.w from (
  select count(*) filter(where x.answers->>m.id::text = m.answer) c,
         count(*) filter(where x.answers->>m.id::text <> m.answer) w
  from exams x join mcqs m on m.id=any(x.qids) where x.id=p_id) s where e.id=p_id $$;

create function submit_exam(p_id bigint,p_answers jsonb) returns void language plpgsql security definer set search_path=public as $$
begin perform chk();
 update exams set answers=p_answers, done=true, submitted=now() where id=p_id and uid=auth.uid() and not done;
 if found then perform grade(p_id); end if; end $$;

create function get_exam(p_id bigint) returns jsonb language plpgsql security definer set search_path=public as $$
declare e exams; o exams; items jsonb;
begin perform chk();
 select * into e from exams where id=p_id and uid=auth.uid();
 if e.id is null then raise 'Exam not found'; end if;
 if e.done then select * into o from exams where grp=e.grp and uid<>e.uid and done limit 1; end if;
 select jsonb_agg(jsonb_build_object('id',m.id,'subject',m.subject,'topic',m.topic,'question',m.q->'question','options',m.q->'options')
  || case when e.done then jsonb_build_object('answer',m.answer,'explanation',m.q->'explanation','trap',m.q->'trap_tag','source',m.q->'source',
   'flagged',m.flagged,'peer',o.answers->>m.id::text) else '{}' end order by u.i) into items
  from unnest(e.qids) with ordinality u(q,i) join mcqs m on m.id=u.q;
 return to_jsonb(e)-'qids' || jsonb_build_object('items',items,'has_peer',o.id is not null); end $$;

create function fix_question(p_qid bigint,p_answer text,p_flag boolean) returns void language plpgsql security definer set search_path=public as $$
declare x bigint;
begin perform chk();
 if not exists(select 1 from exams where uid=auth.uid() and done and p_qid=any(qids)) then raise 'Submit this question first'; end if;
 update mcqs set answer=coalesce(p_answer,answer), flagged=p_flag where id=p_qid;
 for x in select id from exams where done and p_qid=any(qids) loop perform grade(x); end loop; end $$;

create function dashboard() returns jsonb language plpgsql security definer set search_path=public as $$
begin perform chk(); return jsonb_build_object(
 'members',(select count(*) from members),
 'mine',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'type',type,'done',done,'score',score,'total',cardinality(qids),'at',started) order by id desc),'[]') from exams where uid=auth.uid()),
 'invites',(select coalesce(jsonb_agg(jsonb_build_object('grp',grp,'type',type,'total',cardinality(qids))),'[]') from exams x where uid<>auth.uid()
   and not exists(select 1 from exams y where y.grp=x.grp and y.uid=auth.uid())),
 'days',(select coalesce(jsonb_agg(distinct jsonb_build_array(uid,(submitted at time zone 'Asia/Dhaka')::date)),'[]') from exams where done),
 'min_days',(select count(distinct d) from packs where data->>'mode_tag'='MIN')); end $$;

create function export_packs() returns jsonb language plpgsql security definer set search_path=public as $$
begin perform chk(); return (select coalesce(jsonb_agg(p.data || jsonb_build_object('mcqs',
 (select jsonb_agg(q||jsonb_build_object('answer',answer) order by id) from mcqs m where m.pack_id=p.pack_id)) order by p.d desc),'[]') from packs p); end $$;

create function mistakes(p_days int) returns jsonb language plpgsql security definer set search_path=public as $$
begin perform chk(); return (select coalesce(jsonb_agg(jsonb_build_object('date',(e.submitted at time zone 'Asia/Dhaka')::date,'subject',m.subject,'topic',m.topic,
 'question',m.q->>'question','yours',e.answers->>m.id::text,'correct',m.answer,'explanation',m.q->>'explanation','source',m.q->'source') order by e.submitted desc),'[]')
 from exams e join mcqs m on m.id=any(e.qids) where e.uid=auth.uid() and e.done and e.submitted>now()-make_interval(days=>p_days)
 and e.answers->>m.id::text is distinct from m.answer); end $$;

revoke execute on function grade(bigint) from public, anon, authenticated;
