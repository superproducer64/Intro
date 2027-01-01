ALTER TABLE public.prompts ADD CONSTRAINT prompts_user_id_prompt_question_key UNIQUE (user_id, prompt_question);
