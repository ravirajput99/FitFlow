import type { ProgramDto } from '@fitflow/shared';

/** Read-only plan: workout days with their exercises, or the diet's meals. */
export function ProgramView({ program }: { program: ProgramDto }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      {program.notes && <p className="text-fg-muted">{program.notes}</p>}
      {program.kind === 'WORKOUT'
        ? program.content.days.map((day, d) => (
            <div key={d}>
              <h3 className="font-medium">{day.name}</h3>
              <ul className="mt-1 flex flex-col gap-0.5">
                {day.exercises.map((e, i) => (
                  <li key={i}>
                    {e.name} · {e.sets} × {e.reps}
                    {e.restSec ? ` · rest ${e.restSec}s` : ''}
                    {e.notes && <span className="text-fg-muted"> · {e.notes}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))
        : program.content.meals.map((m, i) => (
            <div key={i}>
              <h3 className="font-medium">
                {m.name}
                {m.time && <span className="font-normal text-fg-muted"> · {m.time}</span>}
              </h3>
              <p className="whitespace-pre-line">{m.items}</p>
            </div>
          ))}
    </div>
  );
}
