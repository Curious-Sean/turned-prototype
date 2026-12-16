-- Die Person ordnet ihre Ordner selbst. Row-Level Security gilt für die ganze Zeile, siehe 0009:
-- turned_app ändert die Reihenfolge nur bei Ordnern der eigenen Person.
GRANT UPDATE (reihenfolge) ON ordner TO turned_app;
