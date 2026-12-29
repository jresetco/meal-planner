/** Invented data that every test starts from. Tests import it instead of repeating names and amounts. */
import type { StapleMode, StoreSection } from '@prisma/client'

export const HOUSEHOLD_ID = 'default-household'
export const USER_ID = 'default-user'

export interface SeedRecipe {
  /** The recipe's id, for the default household. */
  id: string
  name: string
  /** As Paprika gives it; null = no yield text. */
  yieldText: string | null
  categories: string[]
  /** One raw line per ingredient, as the Paprika sync stores them. */
  ingredients: string[]
}

// No name here contains "salad", "stir fry", "burger", "gyros" or "dumpling", so that
// the lines of the real pasted list (src/lib/trips/fixture.ts) match nothing by accident.
export const RECIPES: SeedRecipe[] = [
  {
    id: 'white-chicken-chili', name: 'White Chicken Chili', yieldText: '6', categories: ['Dinner', 'Soup'],
    ingredients: [
      '2 lb boneless, skinless chicken breasts',
      '1 yellow onion, diced',
      '3 cloves garlic, minced',
      '2 (15 oz) cans cannellini beans, drained',
      '4 cups chicken broth',
      '1 tsp smoked paprika',
      '1 tbsp olive oil',
      '1/2 cup sour cream',
      '1 bunch cilantro, chopped (optional)',
      'Salt to taste',
    ],
  },
  {
    id: 'sushi-crispy-rice', name: 'Sushi Crispy Rice (Salmon)', yieldText: '4', categories: ['Dinner'],
    ingredients: [
      '2 cups sushi rice',
      '1 lb sushi-grade salmon, diced',
      '3 tbsp soy sauce',
      '2 tbsp mayonnaise',
      '1 tbsp sriracha',
      '1 avocado, sliced',
      '2 green onions, sliced',
    ],
  },
  {
    id: 'sesame-soba', name: 'Cold Sesame Soba Noodles', yieldText: '2', categories: ['Dinner', 'Noodles'],
    ingredients: [
      '8 oz soba noodles',
      '2 tbsp soy sauce',
      '1 tbsp sesame oil',
      '1 cucumber, julienned',
      '2 green onions, sliced',
    ],
  },
  {
    id: 'peanut-soba', name: 'Soba Noodles with Peanut Sauce', yieldText: 'Serves 4', categories: ['Dinner', 'Noodles'],
    ingredients: [
      '12 oz soba noodles',
      '1/2 cup peanut butter',
      '3 tbsp soy sauce',
      '1 lime, juiced',
      '2 carrots, shredded',
    ],
  },
  {
    id: 'slow-cooker-beef-stew', name: 'Slow Cooker Beef Stew', yieldText: '8 servings', categories: ['Dinner', 'Soup'],
    ingredients: [
      '3 lb beef chuck, cubed',
      '4 carrots, chopped',
      '1 1/2 lb potatoes, quartered',
      '2 yellow onions, chopped',
      '4 cups beef broth',
      '2 tbsp tomato paste',
      'Salt',
    ],
  },
  {
    id: 'guinness-beef-stew', name: 'Guinness Beef Stew', yieldText: '6', categories: ['Dinner', 'Soup'],
    ingredients: [
      '2 lb beef chuck, cubed',
      '1 bottle Guinness beer',
      '3 carrots, chopped',
      '1 yellow onion, chopped',
      '3 cups beef broth',
      '2 tbsp olive oil',
    ],
  },
  {
    id: 'turkey-taco-skillet', name: 'Turkey Taco Skillet', yieldText: '4', categories: ['Dinner'],
    ingredients: [
      '1 lb ground turkey',
      '1 can black beans, drained',
      '1 cup salsa',
      '1 red bell pepper, diced',
      '1 cup shredded cheddar cheese',
    ],
  },
  {
    id: 'lemon-roast-chicken', name: 'Lemon Herb Roast Chicken', yieldText: '4-6', categories: ['Dinner'],
    ingredients: ['1 whole chicken', '2 lemons, halved', '6 cloves garlic', '4 sprigs fresh thyme', '2 tbsp olive oil', 'Salt'],
  },
  {
    id: 'sausage-peppers', name: 'Sheet Pan Sausage and Peppers', yieldText: '4', categories: ['Dinner'],
    ingredients: ['1 lb Italian sausage', '2 red bell peppers, sliced', '1 yellow onion, sliced', '2 tbsp olive oil'],
  },
  {
    id: 'black-bean-enchiladas', name: 'Black Bean Enchiladas', yieldText: '4', categories: ['Dinner'],
    ingredients: [
      '2 cans black beans, drained', '8 corn tortillas', '1 can enchilada sauce', '2 cups shredded cheddar cheese',
    ],
  },
  {
    id: 'thai-basil-pork', name: 'Thai Basil Pork', yieldText: '3', categories: ['Dinner'],
    ingredients: [
      '1 lb ground pork', '1 bunch Thai basil', '2 tbsp oyster sauce', '4 cloves garlic, minced', '1 1/2 cups jasmine rice',
    ],
  },
  {
    id: 'creamy-tomato-soup', name: 'Creamy Tomato Soup', yieldText: null, categories: ['Lunch', 'Soup'],
    ingredients: [
      '2 (28 oz) cans whole tomatoes', '1 yellow onion, chopped', '2 cups vegetable broth', '1/2 cup heavy cream',
    ],
  },
  {
    id: 'baked-ziti', name: 'Baked Ziti', yieldText: '8', categories: ['Dinner'],
    ingredients: ['1 lb ziti pasta', '1 jar marinara sauce', '15 oz ricotta', '2 cups shredded mozzarella'],
  },
  {
    id: 'miso-cod', name: 'Miso Glazed Cod', yieldText: '2', categories: ['Dinner'],
    ingredients: ['2 cod fillets', '2 tbsp white miso', '1 tbsp honey', '1 tbsp soy sauce'],
  },
  {
    id: 'chickpea-curry', name: 'Chickpea Coconut Curry', yieldText: '4', categories: ['Dinner'],
    ingredients: [
      '2 cans chickpeas, drained', '1 can coconut milk', '2 tbsp red curry paste', '1 yellow onion, diced', '5 oz spinach',
    ],
  },
  {
    id: 'shrimp-scampi', name: 'Shrimp Scampi Linguine', yieldText: '4', categories: ['Dinner'],
    ingredients: [
      '1 lb shrimp, peeled', '12 oz linguine pasta', '5 cloves garlic, minced', '4 tbsp butter', '1 lemon, juiced',
    ],
  },
  {
    id: 'squash-risotto', name: 'Butternut Squash Risotto', yieldText: '4', categories: ['Dinner'],
    ingredients: [
      '1 butternut squash, cubed', '1 1/2 cups arborio rice', '5 cups vegetable broth', '1/2 cup grated parmesan',
    ],
  },
  {
    // A yield that says nothing about servings.
    id: 'pork-sliders', name: 'Pulled Pork Sliders', yieldText: 'One big tray', categories: ['Dinner'],
    ingredients: ['3 lb pork shoulder', '1 cup barbecue sauce', '12 slider buns', '1 tbsp smoked paprika'],
  },
  {
    id: 'mushroom-barley-soup', name: 'Mushroom Barley Soup', yieldText: '6', categories: ['Lunch', 'Soup'],
    ingredients: ['1 lb mushrooms, sliced', '1 cup pearl barley', '2 carrots, diced', '6 cups beef broth'],
  },
  {
    id: 'spinach-quiche', name: 'Spinach and Feta Quiche', yieldText: 'Makes 1 pie, 8 servings', categories: ['Breakfast'],
    ingredients: ['1 pie crust', '6 large eggs', '10 oz spinach', '4 oz feta, crumbled', '1 cup milk'],
  },
  {
    id: 'honey-garlic-meatballs', name: 'Honey Garlic Meatballs', yieldText: '4', categories: ['Dinner'],
    ingredients: ['1 lb ground beef', '1/3 cup honey', '4 cloves garlic, minced', '1/4 cup soy sauce'],
  },
  {
    id: 'lentil-bolognese', name: 'Lentil Bolognese', yieldText: '6', categories: ['Dinner'],
    ingredients: [
      '1 1/2 cups brown lentils', '1 (28 oz) can crushed tomatoes', '1 yellow onion, diced', '1 lb spaghetti',
    ],
  },
  {
    id: 'blueberry-pancakes', name: 'Blueberry Buttermilk Pancakes', yieldText: 'About 4', categories: ['Breakfast'],
    ingredients: ['2 cups flour', '2 cups buttermilk', '2 eggs', '1 pint blueberries'],
  },
  {
    id: 'overnight-oats', name: 'Overnight Oats', yieldText: '1', categories: ['Breakfast'],
    ingredients: ['1/2 cup rolled oats', '1/2 cup milk', '1 tbsp chia seeds'],
  },
  {
    id: 'banana-walnut-bread', name: 'Banana Walnut Bread', yieldText: '1 loaf', categories: ['Snack'],
    ingredients: ['3 ripe bananas', '2 cups flour', '1 cup walnuts, chopped', '2 eggs'],
  },
]

export interface SeedRecurringItem {
  id: string
  name: string
  quantity: number | null
  unit: string | null
  section: StoreSection
  defaultTicked: boolean
}

export const RECURRING: SeedRecurringItem[] = [
  { id: 'buy-eggs', name: 'Eggs', quantity: 12, unit: null, section: 'EGGS_DAIRY', defaultTicked: true },
  { id: 'buy-milk', name: 'Milk', quantity: 1, unit: 'gallon', section: 'EGGS_DAIRY', defaultTicked: true },
  { id: 'buy-coffee', name: 'Coffee', quantity: null, unit: null, section: 'PANTRY', defaultTicked: true },
  { id: 'buy-paper-towels', name: 'Paper towels', quantity: null, unit: null, section: 'OTHER', defaultTicked: false },
]

export const STAPLES: { ingredientName: string; mode: StapleMode }[] = [
  { ingredientName: 'salt', mode: 'ALWAYS_HAVE' },
  { ingredientName: 'olive oil', mode: 'ALWAYS_HAVE' },
  { ingredientName: 'smoked paprika', mode: 'CHECK_FIRST' },
]

interface SeedMealPlan {
  id: string
  name: string
  startDate: Date
  endDate: Date
  /** Recipe ids, one per day from `startDate`. */
  dinners: string[]
  groceries: { name: string; quantity: number; unit: string; section: StoreSection; mealNames: string[] }[]
}

/** A meal plan with a grocery list, for the planner pages. */
export const MEAL_PLAN: SeedMealPlan = {
  id: 'seed-plan',
  name: 'Seeded Week',
  startDate: new Date('2026-12-28T00:00:00Z'),
  endDate: new Date('2027-01-03T00:00:00Z'),
  dinners: ['turkey-taco-skillet', 'miso-cod', 'baked-ziti'],
  groceries: [
    { name: 'ground turkey', quantity: 1, unit: 'lb', section: 'MEAT_POULTRY', mealNames: ['Turkey Taco Skillet'] },
    { name: 'white miso', quantity: 2, unit: 'tbsp', section: 'ASIAN_MEXICAN', mealNames: ['Miso Glazed Cod'] },
    { name: 'ziti pasta', quantity: 1, unit: 'lb', section: 'PASTA_CANNED', mealNames: ['Baked Ziti'] },
  ],
}
