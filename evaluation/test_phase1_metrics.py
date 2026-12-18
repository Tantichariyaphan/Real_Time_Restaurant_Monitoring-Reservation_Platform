"""
SOFTWARE TESTS ONLY - synthetic data written by hand to check the metric code.
None of these numbers are experimental results and none may be reported as such.

Run:  python -m unittest test_phase1_metrics -v      (from the evaluation folder)
"""
import csv
import json
import os
import shutil
import tempfile
import unittest

import PHASE1_METRICS as M


def row(sid, table, gt, pred, scenario="customer_sitting", thr="0.30", t=0.0, video="synthetic.mp4", **extra):
    r = {"sample_id": sid, "timestamp": f"2000-01-01T00:00:{int(t):02d}", "video_source": video,
         "frame_offset_s": str(t), "table_id": table, "ground_truth_status": gt,
         "predicted_status": pred, "scenario": scenario, "confidence_threshold": thr, "notes": "synthetic"}
    r.update(extra)
    return r


class TestConfusionAndMetrics(unittest.TestCase):
    def test_known_confusion(self):
        # 3 TP, 2 TN, 1 FP, 2 FN -> acc 5/8, prec 3/4, rec 3/5, f1 = 2*.75*.6/1.35
        rows = ([row(f"tp{i}", "T1", "occupied", "occupied", t=i) for i in range(3)] +
                [row(f"tn{i}", "T1", "available", "available", "empty_table", t=10 + i) for i in range(2)] +
                [row("fp0", "T1", "available", "occupied", "staff_walking_past", t=20)] +
                [row(f"fn{i}", "T1", "occupied", "available", "customer_temporarily_leaving", t=30 + i)
                 for i in range(2)])
        valid, excluded = M.validate(rows)
        self.assertEqual(excluded, [])
        o = M.evaluate(valid)["overall"]
        self.assertEqual((o["TP"], o["TN"], o["FP"], o["FN"]), (3, 2, 1, 2))
        self.assertAlmostEqual(o["accuracy"], 5 / 8)
        self.assertAlmostEqual(o["precision"], 3 / 4)
        self.assertAlmostEqual(o["recall"], 3 / 5)
        self.assertAlmostEqual(o["f1"], 2 * 0.75 * 0.6 / 1.35)

    def test_confusion_direction(self):
        # FP must be GT available + pred occupied, FN the reverse
        c = M.confusion([("available", "occupied")])
        self.assertEqual(c["FP"], 1)
        c = M.confusion([("occupied", "available")])
        self.assertEqual(c["FN"], 1)

    def test_zero_division_reported_as_undefined(self):
        # All available, all predicted available: precision and recall undefined
        m = M.metrics_from_confusion(M.confusion([("available", "available")] * 4))
        self.assertEqual(m["accuracy"], 1.0)
        self.assertIsNone(m["precision"])
        self.assertIsNone(m["recall"])
        self.assertIsNone(m["f1"])
        self.assertTrue(any("precision undefined" in n for n in m["notes"]))

    def test_empty_input(self):
        m = M.metrics_from_confusion(M.confusion([]))
        self.assertIsNone(m["accuracy"])
        self.assertIn("no valid samples", m["notes"])

    def test_f1_zero_when_precision_and_recall_zero(self):
        m = M.metrics_from_confusion(M.confusion([("available", "occupied"), ("occupied", "available")]))
        self.assertEqual(m["precision"], 0.0)
        self.assertEqual(m["recall"], 0.0)
        self.assertEqual(m["f1"], 0.0)


class TestValidation(unittest.TestCase):
    def test_missing_and_invalid_ground_truth(self):
        rows = [row("a", "T1", "", "occupied"), row("b", "T1", "maybe", "occupied", t=1),
                row("c", "T1", "occupied", "occupied", t=2)]
        valid, excluded = M.validate(rows)
        self.assertEqual(len(valid), 1)
        reasons = " | ".join(e["reasons"] for e in excluded)
        self.assertIn("missing ground_truth_status", reasons)
        self.assertIn("invalid ground_truth_status", reasons)

    def test_missing_prediction_excluded_not_counted(self):
        valid, excluded = M.validate([row("a", "T1", "occupied", ""), row("b", "T1", "occupied", "occupied", t=1)])
        self.assertEqual(len(valid), 1)
        self.assertIn("missing predicted_status", excluded[0]["reasons"])

    def test_duplicates(self):
        rows = [row("a", "T1", "occupied", "occupied"),
                row("a", "T2", "occupied", "occupied", t=1),           # duplicate sample_id
                row("z", "T1", "occupied", "available")]               # same frame+table+thr
        valid, excluded = M.validate(rows)
        self.assertEqual(len(valid), 1)
        self.assertEqual(len(excluded), 2)

    def test_same_sample_id_allowed_across_thresholds(self):
        rows = [row("a", "T1", "occupied", "occupied", thr="0.25"),
                row("a", "T1", "occupied", "available", thr="0.35")]
        valid, excluded = M.validate(rows)
        self.assertEqual((len(valid), len(excluded)), (2, 0))

    def test_unknown_scenario_and_status_aliases(self):
        valid, excluded = M.validate([row("a", "T1", "Occupied", "FREE", scenario="dancing")])
        self.assertIn("unknown scenario", excluded[0]["reasons"])
        valid, excluded = M.validate([row("a", "T1", "Occupied", "FREE")])
        self.assertEqual(valid[0]["predicted_status"], "available")

    def test_multiple_tables_in_one_frame_are_independent(self):
        rows = [row("f1_T1", "T1", "occupied", "occupied", t=5),
                row("f1_T2", "T2", "available", "occupied", "customer_walking_past", t=5)]
        valid, _ = M.validate(rows)
        r = M.evaluate(valid)
        self.assertEqual(r["by_table"]["T1"]["TP"], 1)
        self.assertEqual(r["by_table"]["T2"]["FP"], 1)
        self.assertEqual(r["by_scenario"]["customer_walking_past"]["FP"], 1)


class TestThresholdComparison(unittest.TestCase):
    def test_comparable(self):
        rows = []
        for thr in ("0.25", "0.30", "0.35"):
            rows += [row(f"s{i}", "T1", "occupied", "occupied", thr=thr, t=i) for i in range(3)]
        valid, _ = M.validate(rows)
        self.assertTrue(M.threshold_comparability(valid)["comparable"])

    def test_not_comparable_different_frames(self):
        rows = [row("s1", "T1", "occupied", "occupied", thr="0.25", t=1),
                row("s1", "T1", "occupied", "occupied", thr="0.35", t=2)]
        valid, _ = M.validate(rows)
        self.assertFalse(M.threshold_comparability(valid)["comparable"])

    def test_not_comparable_different_ground_truth(self):
        rows = [row("s1", "T1", "occupied", "occupied", thr="0.25", t=1),
                row("s1", "T1", "available", "occupied", thr="0.35", t=1)]
        valid, _ = M.validate(rows)
        tc = M.threshold_comparability(valid)
        self.assertFalse(tc["comparable"])
        self.assertIn("different Ground Truth", tc["reason"])


class TestStagesAndStability(unittest.TestCase):
    def test_stage_columns_and_status_changes(self):
        seq_gt = ["occupied"] * 6
        seq_raw = ["occupied", "available", "occupied", "available", "occupied", "occupied"]
        rows = [row(f"s{i}", "T1", seq_gt[i], "occupied", t=i, raw_detection_status=seq_raw[i])
                for i in range(6)]
        valid, _ = M.validate(rows, ["raw_detection_status"])
        rep = M.run(valid, [], ["raw_detection_status"])
        b = rep["by_threshold"]["0.30"]
        self.assertEqual(b["status_changes"]["raw_detection_status"]["total"], 4)
        self.assertEqual(b["status_changes"]["final_status"]["total"], 0)
        self.assertEqual(b["stages"]["raw_detection_status"]["overall"]["FN"], 2)


class TestThresholdIndependentGroundTruth(unittest.TestCase):
    def test_one_gt_row_paired_with_every_threshold(self):
        gt = [dict(row("a", "T1", "occupied", ""), confidence_threshold="", predicted_status="")]
        pred = [{"video_source": "synthetic.mp4", "frame_offset_s": "0", "table_id": "T1",
                 "confidence_threshold": thr, "predicted_status": p}
                for thr, p in (("0.25", "occupied"), ("0.30", "occupied"), ("0.35", "available"))]
        merged, _ = M.merge_predictions(gt, pred)
        valid, excluded = M.validate(merged)
        self.assertEqual((len(valid), len(excluded)), (3, 0))
        self.assertTrue(M.threshold_comparability(valid)["comparable"])
        rep = M.run(valid, [])
        self.assertEqual(rep["by_threshold"]["0.35"]["final_status"]["overall"]["FN"], 1)

    def test_warmup_rows_excluded(self):
        valid, excluded = M.validate([row("a", "T1", "occupied", "available", smoothing_warmup="True"),
                                      row("b", "T1", "occupied", "occupied", t=1, smoothing_warmup="False")])
        self.assertEqual(len(valid), 1)
        self.assertIn("smoothing warm-up step", excluded[0]["reasons"])

    def test_frame_offset_is_enough_time_reference(self):
        r = row("a", "T1", "occupied", "occupied")
        r["timestamp"] = ""
        self.assertEqual(len(M.validate([r])[0]), 1)
        r2 = dict(r, video_source="", frame_offset_s="")
        self.assertIn("missing timestamp", M.validate([r2])[1][0]["reasons"])


class TestExtractorPureParts(unittest.TestCase):
    """Only the parts of PHASE1_EXTRACT_PREDICTIONS.py that need no YOLO / Django."""

    def setUp(self):
        import PHASE1_EXTRACT_PREDICTIONS as X
        self.X = X

    def test_smoothing_replica_matches_production_rules(self):
        # production constants at audit time: occupy 2, vacate 3
        s = self.X.SmoothingReplica(2, 3)
        seq = [True, True, False, False, True, False, False, False]
        out = [s.step(v) for v in seq]
        self.assertEqual(out, [False, True, True, True, True, True, True, False])

    def test_bbox_overlap_vs_foot_point(self):
        from types import SimpleNamespace
        zone = SimpleNamespace(x=0.4, y=0.4, width=0.2, height=0.2)
        # person standing just below the zone: box overlaps, foot outside
        box = [450, 300, 550, 700]           # in a 1000x1000 frame
        self.assertTrue(self.X.bbox_overlaps_zone(box, zone, 1000, 1000))
        self.assertFalse(self.X.foot_in_zone_count(box, zone, 1000, 1000))

    def test_offsets(self):
        self.assertEqual(self.X.offsets(0, 30, 10), [0, 10, 20, 30])


class TestLoadingAndCli(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.d)

    def _csv(self, name, rows):
        p = os.path.join(self.d, name)
        with open(p, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        return p

    def test_csv_and_json_give_same_result(self):
        rows = [row("a", "T1", "occupied", "occupied"), row("b", "T1", "available", "occupied", t=1)]
        pc = self._csv("x.csv", rows)
        pj = os.path.join(self.d, "x.json")
        with open(pj, "w", encoding="utf-8") as f:
            json.dump({"samples": rows}, f)
        a = M.evaluate(M.validate(M.load_rows(pc))[0])["overall"]
        b = M.evaluate(M.validate(M.load_rows(pj))[0])["overall"]
        self.assertEqual(a, b)

    def test_gt_pred_merge_reports_unmatched(self):
        gt = [dict(row("a", "T1", "occupied", ""), predicted_status=""),
              dict(row("b", "T2", "available", "", t=1), predicted_status="")]
        pred = [{"video_source": "synthetic.mp4", "frame_offset_s": "0", "table_id": "T1",
                 "confidence_threshold": "0.3", "predicted_status": "occupied"},
                {"video_source": "synthetic.mp4", "frame_offset_s": "99", "table_id": "T9",
                 "confidence_threshold": "0.3", "predicted_status": "occupied"}]
        merged, info = M.merge_predictions(gt, pred)
        valid, excluded = M.validate(merged)
        self.assertEqual(len(valid), 1)                      # T1 matched
        self.assertEqual(len(excluded), 1)                   # T2 has no prediction
        self.assertEqual(len(info["unmatched_predictions"]), 1)

    def test_cli_writes_outputs_and_refuses_overwrite(self):
        p = self._csv("in.csv", [row("a", "T1", "occupied", "occupied")])
        out = os.path.join(self.d, "out")
        self.assertEqual(M.main(["--input", p, "--out", out]), 0)
        for f in ("phase1_metrics.json", "phase1_summary.md", "phase1_rows_evaluated.csv",
                  "phase1_rows_excluded.csv"):
            self.assertTrue(os.path.exists(os.path.join(out, f)))
        with self.assertRaises(SystemExit):
            M.main(["--input", p, "--out", out])

    def test_strict_mode(self):
        p = self._csv("in.csv", [row("a", "T1", "occupied", ""), row("b", "T1", "occupied", "occupied", t=1)])
        self.assertEqual(M.main(["--input", p, "--out", os.path.join(self.d, "o"), "--strict"]), 2)


if __name__ == "__main__":
    unittest.main()
