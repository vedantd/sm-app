"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {puzzleShelf} from "@/lib/community-puzzles";
import {UiIcon} from "../UiIcon";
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
      <div className="daily-streak-title"><UiIcon name="flame" width="24" height="24"/><strong>{habit.streak}</strong><span> day streak</span></div>
      <span className="daily-habit-status">{habit.playedToday?"✓ Today complete":"Play today"}</span>
    </div>
    <DayGrid habit={habit}/>
    <p className="sub">{habit.playedToday?"Come back tomorrow for a new position.":"Lock in a move to build your streak."} Resets at 00:00 UTC.</p>
  </div>;
}

export function ProfileDailyHabit({owner}: {owner:string}){
  const [state,setState]=useState<{owner:string;habit:Habit}>();
  useEffect(()=>{
    const controller=new AbortController();
    puzzleShelf(controller.signal).then(s=>{if(!controller.signal.aborted&&s.habit)setState({owner,habit:s.habit});}).catch(()=>{});
    return ()=>controller.abort();
  },[owner]);
  if(state?.owner!==owner)return null;
  return <section className="profile-habit"><DailyHabit habit={state.habit}/><Link className="results-text-link" href="/discover">Today’s challenge <UiIcon name="chevron"/></Link></section>;
}
