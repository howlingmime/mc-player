export interface Goal {
  id: string;
  description: string;
  priority: number;
  status: 'pending' | 'active' | 'completed' | 'failed';
  progress: number;
  subGoals: Goal[];
  createdAt: number;
}

export class GoalManager {
  private goals: Goal[] = [];
  private currentGoal: Goal | null = null;

  addGoal(description: string, priority = 5): Goal {
    const goal: Goal = {
      id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      description,
      priority,
      status: 'pending',
      progress: 0,
      subGoals: [],
      createdAt: Date.now(),
    };

    this.goals.push(goal);
    this.goals.sort((a, b) => b.priority - a.priority);

    return goal;
  }

  setCurrentGoal(goal: Goal | null) {
    if (this.currentGoal) {
      this.currentGoal.status = 'pending';
    }
    this.currentGoal = goal;
    if (goal) {
      goal.status = 'active';
    }
  }

  getCurrentGoal(): Goal | null {
    return this.currentGoal;
  }

  getNextGoal(): Goal | null {
    // Find highest priority pending goal
    return this.goals.find(g => g.status === 'pending') || null;
  }

  completeGoal(goalId: string) {
    const goal = this.goals.find(g => g.id === goalId);
    if (goal) {
      goal.status = 'completed';
      goal.progress = 100;

      if (this.currentGoal?.id === goalId) {
        this.currentGoal = null;
      }
    }
  }

  failGoal(goalId: string) {
    const goal = this.goals.find(g => g.id === goalId);
    if (goal) {
      goal.status = 'failed';

      if (this.currentGoal?.id === goalId) {
        this.currentGoal = null;
      }
    }
  }

  updateProgress(goalId: string, progress: number) {
    const goal = this.goals.find(g => g.id === goalId);
    if (goal) {
      goal.progress = Math.min(100, Math.max(0, progress));
    }
  }

  getActiveGoals(): Goal[] {
    return this.goals.filter(g => g.status === 'pending' || g.status === 'active');
  }

  removeCompletedGoals() {
    this.goals = this.goals.filter(g => g.status !== 'completed');
  }

  getSummary(): string {
    const lines: string[] = [];

    if (this.currentGoal) {
      lines.push(`Current goal: ${this.currentGoal.description} (${this.currentGoal.progress}%)`);
    }

    const pending = this.goals.filter(g => g.status === 'pending').slice(0, 3);
    if (pending.length > 0) {
      lines.push(`Pending goals: ${pending.map(g => g.description).join(', ')}`);
    }

    return lines.join('\n');
  }
}

// Default survival goals - ordered by what to do first
export function createSurvivalGoals(): Array<{ description: string; priority: number }> {
  return [
    { description: 'Collect 10 wood logs by breaking trees (use collect skill with oak_log)', priority: 10 },
    { description: 'Craft wooden planks from logs', priority: 9 },
    { description: 'Craft sticks from planks', priority: 8 },
    { description: 'Craft a wooden pickaxe', priority: 7 },
    { description: 'Mine 20 stone blocks (use collect skill with stone)', priority: 6 },
    { description: 'Craft stone tools (pickaxe, sword, axe)', priority: 5 },
    { description: 'Hunt animals for food if hungry', priority: 4 },
    { description: 'Find and mine coal ore for torches', priority: 3 },
    { description: 'Build a simple shelter before night', priority: 2 },
    { description: 'Explore and find iron ore', priority: 1 },
  ];
}
