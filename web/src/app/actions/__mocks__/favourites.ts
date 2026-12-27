/**
 * Storybook full mock for ../favourites, which imports the auth server and Firestore. The stars
 * and the search in the uplift read it, and only for a signed-in visitor.
 */
import { fn } from "storybook/test";

export const listFavourites = fn(() => Promise.resolve<string[]>([]));
export const setFavourite = fn((_code: string, _on: boolean) => Promise.resolve<string[] | null>([]));
