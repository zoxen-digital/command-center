import mongoose from "mongoose";
import { dbConnect, Project, Task, Note } from "./db";

// Zoxen Studio (international/a-studio) keeps its games and apps in the same MongoDB cluster,
// database STUDIO_DB (default "game"), collection "studio_projects". Command mirrors them read-only:
// created there -> appears here; progress/stage changed there -> updated here; removed there -> removed here.

const STAGES = ["idea", "in_progress", "ready_to_test", "ready_to_deploy", "launched"];
const PHASES = ["Idea", "In Progress", "Ready to Test", "Ready to Deploy", "Launched"];
const STATUS: Record<string, string> = { idea: "idea", in_progress: "active", ready_to_test: "active", ready_to_deploy: "active", launched: "done" };

const g = globalThis as unknown as { _studioSync?: { at: number; run?: Promise<void> } };

/** Pulls Studio projects at most every 20 seconds (pass force to run now). Never throws. */
export async function syncStudio(force = false) {
  const state = (g._studioSync ||= { at: 0 });
  if (state.run) return state.run;
  if (!force && Date.now() - state.at < 20_000) return;
  state.run = (async () => {
    try {
      await dbConnect();
      const list = (await mongoose.connection.useDb(process.env.STUDIO_DB || "game", { useCache: true }).collection("studio_projects").find({}).toArray()) as any[];
      const ids = new Set<string>();
      for (const s of list) {
        const studioId = String(s._id);
        ids.add(studioId);
        const stage = STAGES.includes(s.stage) ? s.stage : "idea";
        const kind = s.kind === "app" ? "App" : "Game";
        const set = {
          name: s.name,
          category: kind,
          description: [kind, s.engine, s.platform].filter(Boolean).join(" · "),
          status: STATUS[stage],
          phases: PHASES,
          phase: STAGES.indexOf(stage),
          progress: Math.max(0, Math.min(100, Number(s.progress) || 0)),
          color: s.color || "#2639e8",
          url: s.storeUrl || "",
          folder: s.folder ? `international/${s.folder}` : "",
          source: "studio",
          studioId,
        };
        await Project.updateOne({ studioId }, { $set: set, $setOnInsert: { order: 1000 } }, { upsert: true });
      }
      // Removed in Studio: remove here too, but keep any tasks and notes made in Command (they lose the project link).
      const gone = await Project.find({ source: "studio", studioId: { $nin: [...ids] } }, { _id: 1 }).lean();
      if (gone.length) {
        const gid = gone.map((x: any) => x._id);
        await Promise.all([Task.updateMany({ projectId: { $in: gid } }, { projectId: null }), Note.updateMany({ projectId: { $in: gid } }, { projectId: null })]);
        await Project.deleteMany({ _id: { $in: gid } });
      }
      state.at = Date.now();
    } catch (e) {
      console.error("[studio sync]", (e as Error).message);
      state.at = Date.now(); // try again a bit later, never block the page
    } finally {
      state.run = undefined;
    }
  })();
  return state.run;
}
