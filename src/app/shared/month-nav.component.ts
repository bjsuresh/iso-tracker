import { Component, computed, model } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular';
import { addMonths, monthLabel, thisMonth } from '../core/dates';

/** Previous / next month buttons around the month name. */
@Component({
  selector: 'app-month-nav',
  imports: [IonButton, IonIcon],
  template: `
    <div class="month-nav">
      <ion-button fill="clear" size="small" (click)="month.set(prev())" aria-label="Previous month">
        <ion-icon slot="icon-only" name="chevron-back" />
      </ion-button>
      <button class="month-name" (click)="month.set(current)" [title]="'Go to ' + label(current)"><span class="long">{{ label(month()) }}</span><span class="short">{{ short(month()) }}</span></button>
      <ion-button fill="clear" size="small" (click)="month.set(next())" aria-label="Next month">
        <ion-icon slot="icon-only" name="chevron-forward" />
      </ion-button>
    </div>
  `,
})
export class MonthNavComponent {
  readonly month = model.required<string>();
  readonly current = thisMonth();
  readonly prev = computed(() => addMonths(this.month(), -1));
  readonly next = computed(() => addMonths(this.month(), 1));
  label(m: string) {
    return monthLabel(m, true);
  }
  short(m: string) {
    return monthLabel(m);
  }
}
