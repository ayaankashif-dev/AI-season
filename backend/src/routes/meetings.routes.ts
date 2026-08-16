import { Router } from "express";
import { asyncRoute } from "@/http/middleware";
import {
  finalizeMeeting,
  forceMeetingReminderNow,
  getMeetingForLead,
} from "@/modules/meetings";

export const meetingsRouter = Router();

meetingsRouter.get(
  "/lead/:leadId",
  asyncRoute(async (req, res) => {
    res.json(await getMeetingForLead(req.params.leadId));
  }),
);

meetingsRouter.post(
  "/",
  asyncRoute(async (req, res) => {
    res.json(await finalizeMeeting(req.body));
  }),
);

/** Dev trigger: bypasses the 30-minute window and the reminderSentAt gate. */
meetingsRouter.post(
  "/:meetingId/remind",
  asyncRoute(async (req, res) => {
    res.json(await forceMeetingReminderNow({ meetingId: req.params.meetingId }));
  }),
);
