import type { DailyHabit as Habit } from "@/lib/community-puzzles";

export function DayGrid({habit}: {habit: Habit}) {
  return <div className="daily-week" aria-label="Daily participation over the last seven UTC days">
    {habit.week.map((day,i) => <div key={day.date} className="daily-day">
      <span>{new Date(day.date+"T12:00:00Z").toLocaleDateString("en",{weekday:"short",timeZone:"UTC"})}</span>
      <span className={"daily-cell"+(day.played?" completed":"")+(i===6?" today":"")} aria-label={day.date+(day.played?": played":": not played")}>{day.played?"✓":"·"}</span>
    </div>)}
  </div>;
}

export function DailyHabit({habit}: {habit: Habit}) {
  return <div className="daily-habit" aria-label="Daily streak">
    <div className="daily-habit-head">
      <div><strong>{habit.streak}</strong><span> day streak</span></div>
      <span className="daily-habit-status">{habit.playedToday?"✓ Today complete":"Play today"}</span>
    </div>
    <DayGrid habit={habit}/>
    <p className="sub">{habit.playedToday?"Come back tomorrow for a new position.":"Lock in a move to build your streak."} Resets at 00:00 UTC.</p>
  </div>;
}
