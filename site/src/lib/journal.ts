import { getCollection, type CollectionEntry } from "astro:content";
import { selectPublished } from "./publication";

export const publishedJournal = async (): Promise<Array<CollectionEntry<"journal">>> =>
  selectPublished(await getCollection("journal"));

const formattedDate = new Intl.DateTimeFormat("en", {
  dateStyle: "long",
  timeZone: "UTC",
});

export const journalDate = (date: Date): string => formattedDate.format(date);
