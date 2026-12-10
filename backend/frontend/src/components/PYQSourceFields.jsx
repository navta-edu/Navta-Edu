import classes from '../../../config/classLevels.json';
import { COMBINED_SENIOR_CLASS } from '../utils/preparationScope';
export default function PYQSourceFields({ value, onChange, classOptions = classes, requiredClass = false }) {
  const competitive = /\b(jee|neet)\b/i.test(value.examAuthority || value.examName || '');
  const sourceChanged = source => {
    onChange('examAuthority', source);
    if (/\b(jee|neet)\b/i.test(source)) onChange('classLevel', COMBINED_SENIOR_CLASS);
    else {
      if (value.classLevel === COMBINED_SENIOR_CLASS) onChange('classLevel', '');
      onChange('paperScope', 'subject');
    }
  };
  return <fieldset className="grid gap-3 sm:grid-cols-3">
    <legend className="mb-2 font-semibold">Paper source and PYQ eligibility</legend>
    <label>Paper kind<select name="paperKind" className="block w-full rounded border bg-transparent p-2" value={value.paperKind || 'unclassified'} onChange={event => onChange('paperKind', event.target.value)}>
      <option value="unclassified">Unclassified / needs source check</option><option value="pyq">Actual previous-year exam paper</option><option value="sample">Sample question paper (SQP)</option><option value="practice">Practice / preparatory paper</option>
    </select></label>
    <label>Examination source<select name="examAuthority" className="block w-full rounded border bg-transparent p-2" required={value.paperKind === 'pyq'} value={value.examAuthority || ''} onChange={event => sourceChanged(event.target.value)}>
      <option value="">Choose source</option>{['CBSE', 'NEET', 'JEE Main', 'JEE Advanced'].map(source => <option key={source}>{source}</option>)}
    </select></label>
    <label>Paper class<select name="classLevel" className="block w-full rounded border bg-transparent p-2" required={requiredClass || value.paperKind === 'pyq'} value={competitive ? COMBINED_SENIOR_CLASS : value.classLevel || ''} onChange={event => onChange('classLevel', event.target.value)}>
      {competitive ? <option value={COMBINED_SENIOR_CLASS}>Class 11 &amp; 12</option> : <><option value="">Choose class</option>{classOptions.map(level => <option key={level}>{level}</option>)}</>}
    </select></label>
    {competitive && <label>Paper type<select name="paperScope" className="block w-full rounded border bg-transparent p-2" value={value.paperScope || 'subject'} onChange={event => onChange('paperScope', event.target.value)}>
      <option value="full">Full paper — all subjects</option><option value="subject">Subject-wise paper</option>
    </select></label>}
    <p className="text-sm sm:col-span-3">Only papers explicitly marked as actual PYQs with examination source, year and class enter the PYQ-only question bank. NEET and JEE cover Class 11 &amp; 12 together; board papers keep separate classes. Sample and practice papers stay separate.</p>
  </fieldset>;
}
