const seed = [
  ['python', 'Programming', 'Python', ['Python 3'], ['Automation', 'Data analysis', 'Web development']],
  ['javascript', 'Programming', 'JavaScript', ['JS'], ['Browser development', 'Node.js']],
  ['react', 'Programming', 'React', ['React.js'], ['Hooks', 'Component design']],
  ['sql', 'Data', 'SQL', [], ['Queries', 'Database design']],
  ['excel', 'Data', 'Excel', ['Microsoft Excel'], ['Pivot tables', 'Formulas']],
  ['ml', 'Data', 'Machine Learning', ['ML'], ['Classification', 'Model evaluation']],
  ['cybersecurity', 'Security', 'Cybersecurity', ['Information Security'], ['SOC operations', 'Network security']],
  ['ui-ux', 'Design', 'UI/UX', ['UI UX', 'User experience'], ['Wireframing', 'Usability testing']],
  ['design', 'Design', 'Graphic Design', [], ['Typography', 'Brand identity']],
  ['photography', 'Creative', 'Photography', [], ['Portraits', 'Editing']],
  ['speaking', 'Communication', 'Public Speaking', [], ['Presentation', 'Storytelling']]
];

export const catalog = seed.map(([id, category, name, aliases, specializations]) => ({
  id, category, name, aliases, specializations, provenance: 'SkillLoop local seed'
}));

export function skillKey(name) {
  const key = String(name).trim().toLowerCase();
  return catalog.find(s => [s.name,...s.aliases].some(alias => alias.toLowerCase() === key))?.id || key;
}
