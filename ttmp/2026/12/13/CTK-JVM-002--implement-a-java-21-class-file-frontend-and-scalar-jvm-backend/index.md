---
Title: Implement a Java 21 class file frontend and scalar JVM backend
Ticket: CTK-JVM-002
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:36:38.53467872-05:00
WhatFor: ""
WhenToUse: ""
---

# Implement a Java 21 class file frontend and scalar JVM backend

## Overview

The frontend imports previously verified static integer methods into Mid. The backend emits standalone Java 21 classes from closed scalar Mid modules. The two compiler workspaces ship no JDK dependency. OpenJDK verified the generated classes and the differential script compared four computations over fifteen inputs per toolkit mode.

- [Design, implementation report and reproduction](design-doc/01-compile-java-21-integer-methods-through-mid-and-back.md)
- [Implementation diary](log/01-jvm-implementation-diary.md)
- [115 pinned OpenJDK integer methods](../../../../../apps/jvm/conformance/jtreg.json) and [1,495 comparison rows per toolkit mode](sources/jtreg-expanded-run.txt)
- [OpenJDK driver](../../../../../apps/jvm/conformance/01-openjdk.mjs)
- [Execution transcript](sources/openjdk-run.txt)
- [Repaired gate receipt](sources/jdk-repaired.txt)
- [Tasks](tasks.md)
- [Changelog](changelog.md)
