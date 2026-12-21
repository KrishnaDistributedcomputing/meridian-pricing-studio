-- Keep the original pricing category, status and notes. Existing reports did
-- not specify a product or a type, so do not infer either from their text.
alter table feedback
  add column product text not null default 'unclassified',
  add column feedback_type text not null default 'unclassified',
  add constraint feedback_classification_check check (
    (product = 'unclassified' and feedback_type = 'unclassified')
    or (
      product in (
        'meridian', 'architectures', 'cost-models', 'calculator', 'estimates', 'sheets',
        'ai', 'fabric', 'avd', 'capacity', 'catalog', 'changes', 'engines', 'reports', 'account', 'guide', 'other'
      )
      and feedback_type in ('bug', 'feature', 'both')
    )
  );

-- Keep the paired defaults for older servers during rollout or rollback.
-- The new API requires both choices, with an optional pricing category.
alter table feedback
  alter column category set default 'other';
