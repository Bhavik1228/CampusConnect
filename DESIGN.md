---
name: Campus Connect
description: A calm, role-aware visual system for school workspaces.
colors:
  campus-teal: "#087e83"
  deep-teal: "#06676b"
  campus-navy: "#142b49"
  cool-paper: "#f4f7fa"
  white-surface: "#ffffff"
  ink: "#1f2937"
  muted-ink: "#526477"
  cool-border: "#d9e2ea"
  success-green: "#16804a"
  success-wash: "#e8f4ec"
  warning-ochre: "#a75c00"
  warning-wash: "#fef3e2"
  alert-red: "#b42318"
  teal-wash: "#e7f2f3"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, sans-serif"
    fontSize: "clamp(42px, 5.5vw, 67px)"
    fontWeight: 700
    lineHeight: 1.075
    letterSpacing: "-3.5px"
  marketing-display:
    fontFamily: "Host Grotesk, sans-serif"
    fontSize: "clamp(39px, 5.4vw, 70px)"
    fontWeight: 500
    lineHeight: 1.02
    letterSpacing: "-0.055em"
  headline:
    fontFamily: "Plus Jakarta Sans, sans-serif"
    fontSize: "clamp(24px, 3vw, 31px)"
    fontWeight: 700
    letterSpacing: "-1px"
  body:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
  navigation:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
  field:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  button:
    fontFamily: "DM Sans, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
rounded:
  button: "6px"
  field: "8px"
  navigation: "9px"
  card: "14px"
  pill: "20px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.campus-teal}"
    textColor: "{colors.white-surface}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "0 14px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.deep-teal}"
  button-quiet:
    backgroundColor: "{colors.white-surface}"
    textColor: "{colors.muted-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.button}"
    padding: "0 14px"
    height: "44px"
  content-card:
    backgroundColor: "{colors.white-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "20px"
  input-field:
    backgroundColor: "{colors.white-surface}"
    textColor: "{colors.ink}"
    typography: "{typography.field}"
    rounded: "{rounded.field}"
    padding: "0 11px"
    height: "40px"
  navigation-active:
    backgroundColor: "{colors.campus-teal}"
    textColor: "{colors.white-surface}"
    typography: "{typography.navigation}"
    rounded: "{rounded.navigation}"
    padding: "0 10px"
    height: "37px"
  status-positive:
    backgroundColor: "{colors.success-wash}"
    textColor: "{colors.success-green}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "4px 8px"
---

# Design System: Campus Connect

## Overview

**Creative North Star: "The Everyday School Workspace"**

Campus Connect pairs a calm, task-focused interface with the practical density of school administration and learning workflows. Both the public landing page and operational workspace use a cool, light canvas, the same teal accent, and clear school-focused language. The landing page uses a scoped Host Grotesk display face and a live workspace visual; the signed-in product retains its established typography and compact controls.

The visual language is dependable rather than ornamental: color marks actions, selected navigation, and status; borders define most panel edges; and shadows stay soft. Keep the Campus Connect identity intact while allowing school-level branding to sit within the product's shared visual framework.

**Key Characteristics:**
- Calm and legible, with a task-first hierarchy.
- Compact controls and structured information panels.
- Teal interaction cues against cool neutral surfaces.
- A clear public landing page that presents available features without overstating work in development.

## Colors

The palette centers on a clear campus teal, supported by deep navy, cool paper-like neutrals, and restrained semantic status colors.

### Primary
- **Campus Teal:** Primary actions, selected navigation, and interactive emphasis.
- **Deep Teal:** Hover emphasis for primary controls.

### Secondary
- **Campus Navy:** Structural hierarchy and the landing page's closing call-to-action; it supports the teal rather than competing as a second action color.

### Neutral
- **Cool Paper:** The light operational page canvas.
- **White Surface:** Cards, fields, menus, and other raised or contained work areas.
- **Ink:** Primary reading text and high-importance labels.
- **Muted Ink:** Supporting copy and secondary labels.
- **Cool Border:** Panel, field, and divider boundaries.
- **Teal Wash:** Quiet backgrounds for selected or related states.

Success green and its wash, warning ochre and its wash, and alert red are reserved for positive, cautionary, and error states.

### Named Rules
**The Shared Paper Rule.** Keep the public landing page and operational workspace on cool, light surfaces; use navy for hierarchy and focused contrast rather than making the entire public page dark.

**The Accent-for-Wayfinding Rule.** Use teal to clarify the primary action or current selection. Keep semantic success, warning, and error colors tied to their meaning.

## Typography

- **Product Display Font:** Plus Jakarta Sans (with a sans-serif fallback).
- **Public Marketing Display Font:** Host Grotesk, scoped to landing-page headlines; use DM Sans for its body copy.
- **Body Font:** DM Sans (with a sans-serif fallback).
- **Label/Mono Font:** DM Sans for labels; use the existing monospace stack only for technical identifiers.

**Character:** Plus Jakarta Sans gives signed-in page titles a firm, rounded presence. Host Grotesk gives the public landing page a more measured display voice, while DM Sans carries dense operational reading, forms, and landing-page body copy.

### Hierarchy
- **Product Display** (700, responsive 42–67px, tight 1.075 line height): Signed-in product headings.
- **Marketing Display** (500, responsive 39–70px, 1.02 line height): Public landing-page headlines.
- **Headline** (700, responsive 24–31px): Operational page titles.
- **Title** (600–700, commonly 15–18px): Card and section headings.
- **Body** (400, 16px, 1.5 line height): Default reading text; smaller supporting copy commonly uses 14px.
- **Label** (600–700, commonly 14px): Form labels, navigation, and control text.

## Layout

The signed-in workspace is a two-part desktop layout: a sticky, white navigation rail beside a centered content region. The rail is 258px wide and can collapse to 72px. Main content is capped at 1370px, with responsive horizontal padding from 20px to 54px; dashboard cards use a 16px gap and split into a wider primary column and a narrower supporting column. The public page uses a centered 1200px content edge, a fixed compact header, and full-screen sections that stack cleanly on mobile.

The interface favors compact, repeatable spacing around 8px, 12px, 16px, and 20px, with larger 24px and 32px steps for separation. At smaller widths, multi-column dashboards and forms stack, headings and controls wrap, and navigation adapts to mobile. Responsive thresholds are page-family-specific; common observed cutoffs include 600px, 740px, 760px, and 850px rather than one universal breakpoint.

Account access uses a light split layout on wide screens: a truthful school-workspace preview sits beside a focused sign-in or sign-up form. On narrow screens, the form becomes the focus in a single column. Login, account creation, password reset, and password recovery remain within the existing authentication flow.

## Elevation & Depth

Depth is a restrained hybrid: thin borders and tonal surfaces do most of the structural work, while a low-opacity navy shadow separates reusable cards and floating menus from the canvas. The confirmed interface voice is discreet, with no heavy stacked elevation.

### Shadow Vocabulary
- **Soft panel shadow** (`0 12px 36px rgba(20, 43, 73, 0.045)`): Shared card and menu elevation; use it to lift a contained surface gently, not to imply a modal layer.

**The Border-First Rule.** Use a clear border to define a surface; reserve the soft shadow for quiet separation.

## Shapes

The shape language is modestly rounded and consistent with compact controls. In the signed-in workspace, primary buttons use a 6px radius, fields 8px, navigation items 9px, and content cards 14px. The public page uses 8px actions and 13px cards. Status pills are fully rounded. Prefer thin cool borders over heavy outlines; use clipping only where content genuinely needs containment.

## Components

### Buttons
- **Character:** Compact, direct, and clearly stateful.
- **Shape:** Gently rounded (6px in the workspace; 8px on the public landing page).
- **Primary:** Teal fill, white text, 14px horizontal padding, and a 44px minimum height.
- **Hover / Focus:** Darken the teal on hover; retain the shared 3px visible focus outline with a 2px offset.
- **Quiet:** White surface with a cool border and muted text; use for secondary actions.

### Chips
- **Style:** Small, readable labels with a soft semantic fill and clear foreground color.
- **State:** Positive status uses a pale green wash and success green; muted states stay neutral. Do not use status colors as generic decoration.

### Cards / Containers
- **Corner Style:** Gently rounded (14px).
- **Background:** White against the cool page canvas.
- **Shadow Strategy:** A thin border defines the card; the shared low-opacity shadow adds only subtle separation.
- **Internal Padding:** 20px for standard content cards; stat cards use about 18–19px.

### Inputs / Fields
- **Style:** White fill, cool border, 8px corners, 11px horizontal padding, and a 40px minimum height.
- **Focus:** A clearly visible 3px outline with 2px offset; preserve the field's layout when focused.
- **Error / Disabled:** Use the existing semantic error feedback; disabled fields use a quieter surface and text treatment.

### Navigation
- **Style:** A white vertical rail with compact 37px items, 9px corners, and DM Sans labels.
- **Default / Hover / Active:** Muted at rest, lightly tinted on hover, and teal with white text when selected.
- **Responsive treatment:** The desktop rail collapses to icons; mobile navigation uses the existing responsive shell rather than squeezing desktop labels.

## Do's and Don'ts

### Do:
- **Do** keep both the signed-in workspace and public landing page light, information-led, and grounded in the shared teal and cool-neutral palette.
- **Do** use the existing teal for primary actions and selected navigation, and semantic colors only for status.
- **Do** preserve clear keyboard focus with a 3px outline and 2px offset.
- **Do** use the established compact control sizes and gently rounded card, field, and button shapes.

### Don't:
- **Don't** turn routine operational screens into decorative marketing compositions.
- **Don't** use shadows as the main way to separate every panel; borders and surface contrast do that work.
- **Don't** use positive, warning, or error colors as interchangeable accents.
