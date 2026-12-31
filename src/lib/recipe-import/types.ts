/** Shared types for importing a recipe from a YouTube video into Paprika. */

export interface VideoComment {
  text: string
  author: string
  /** Written by the channel that posted the video. */
  isCreator: boolean
  likes: number
}

export interface VideoInfo {
  videoId: string
  /** Canonical https://www.youtube.com/shorts/{id} or /watch?v={id} URL. */
  url: string
  title: string
  channel: string
  channelId: string | null
  description: string
  comments: VideoComment[]
  commentsSource: 'data-api' | 'web' | 'none'
  /** Still images YouTube publishes for the video, best candidates first. Verified to exist. */
  frames: string[]
  /** Non-fatal problems worth showing the user, e.g. comments could not be read. */
  warnings: string[]
}

export interface ParsedRecipe {
  name: string
  /** One line per ingredient, as written by the source. A line ending in a colon ("Dressing:") names the group below it. */
  ingredients: string[]
  /** One entry per step. */
  directions: string[]
  servings: string
  prepTime: string
  cookTime: string
  totalTime: string
  description: string
  nutrition: string
  imageUrl: string | null
}

/** Where the ingredients came from, most to least trustworthy. */
export type RecipeSourceKind = 'recipe-page' | 'video-text' | 'video-ai' | 'none'

export interface PageRecipe {
  recipe: ParsedRecipe
  /** Final URL after redirects. */
  url: string
}
