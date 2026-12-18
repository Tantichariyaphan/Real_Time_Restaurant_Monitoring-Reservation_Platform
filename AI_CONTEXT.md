# SAFIE AI - PROJECT CONTEXT

## Project Goal

Safie AI is an AI-powered restaurant reservation and table occupancy monitoring system.

The system combines:

* Restaurant reservation management
* AI CCTV occupancy detection
* Real-time table status monitoring
* Restaurant operations dashboard

This project is built as a Final Year Project but should be developed with production SaaS architecture in mind.

---

# Core Principle

The system must always prioritize:

1. Reliability
2. Deterministic behavior
3. Simple restaurant workflows
4. Explainable AI

Never sacrifice reliability for AI complexity.

---

# Architecture Overview

## Setup Phase

Restaurant owner configures table zones.

Workflow:

Upload CCTV image
↓
Auto Detect Tables (YOLO + OpenCV)
↓
Suggest Table Zones
↓
Owner Adjust Zones
↓
Save Zones

Saved Zones become the source of truth.

Table zones are not generated dynamically during runtime.

---

## Runtime Phase

Runtime must never perform table detection.

Runtime only performs:

Detect Person
↓
Get Foot Point
↓
Check Foot Point Inside Zone
↓
Temporal Smoothing
↓
Update Occupancy

This process repeats every 10-30 seconds.

---

# Occupancy Rules

## Source of Truth

Saved table zones are the only valid source of truth.

Never replace saved zones with runtime-detected rectangles.

Never re-run table detection during runtime.

---

## Person Assignment

Use:

Foot Point Inside Zone

Example:

zx <= foot_x <= zx + zw
zy <= foot_y <= zy + zh

Do not use nearest table assignment.

Do not use nearest zone assignment.

Reason:

Nearest assignment can incorrectly assign walking customers to nearby tables.

---

## Detection Confidence

Default confidence:

0.35

Do not reduce below:

0.30

Without explicit approval.

Reason:

Restaurant environments contain chairs, shadows, decorations, reflections and false positives.

---

## Temporal Smoothing

Must remain enabled.

Occupancy status should not change from a single frame.

Use multiple consecutive detections before status transition.

Reason:

YOLO may miss seated customers for 1-2 frames.

---

## Motion Detection

Optional enhancement.

Can be used together with occupancy detection.

Example:

Person detected
OR
Motion detected

→ Occupied

Useful for customers sitting still.

---

# Booking System

Booking workflow:

pending
→ confirmed
→ arrived
→ completed

Cancelled is possible before completion.

---

# Booking Status Rules

pending

Awaiting approval.

confirmed

Reservation accepted.

Customer has NOT arrived yet.

arrived

Restaurant staff manually confirms customer arrival.

Never automatically mark arrived.

completed

Restaurant staff manually completes booking.

Never automatically complete booking.

---

# Dashboard Philosophy

The dashboard is for restaurant staff.

Not developers.

Not administrators.

Every screen should answer:

"What requires attention right now?"

---

# Dashboard Priority Order

1. Operations Summary

2. AI Occupancy Summary

3. Pending Approval

4. Needs Attention

5. Upcoming Reservations

6. Arrived

7. Completed

8. Cancelled

---

# Customer Experience

Customers care about:

* Reservation confirmed
* Reservation time
* Countdown until arrival
* Restaurant information

Customers do not care about:

* Internal table IDs
* AI detection details
* Operational metrics

---

# Restaurant Experience

Restaurant staff care about:

* Who arrives next
* Which tables are occupied
* Which bookings require action
* Pending approvals
* Late customers

Optimize for speed and visibility.

---

# AI Integration Rules

AI must assist restaurant operations.

AI must never become the source of truth.

The source of truth is always:

Database
+
Owner-configured table zones

AI provides recommendations and occupancy signals only.

---

# Things AI Must Never Change

Do not replace:

Foot Point Inside Zone

with

Nearest Zone

Do not run table detection during runtime.

Do not auto-mark arrived.

Do not auto-mark completed.

Do not remove temporal smoothing.

Do not reduce occupancy reliability for additional AI features.

Reliability is more important than sophistication.

---

# Future Roadmap

Phase 1

Reservation System

Phase 2

AI Occupancy Monitoring

Phase 3

Operations Dashboard

Phase 4

Analytics

Phase 5

Multi-Restaurant SaaS

Every new feature should align with this roadmap.
