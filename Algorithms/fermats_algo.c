#include <stdio.h>
#include <math.h>

/* Find a factor by writing n as the difference of two squares. */
long long fermat(long long n, int max_iterations)
{
    if (n < 4)
        return 0;

    if (n % 2 == 0)
        return 2;

    long long a = (long long)sqrt((double)n);

    if (a * a < n)
        a++;

    for (int i = 0; i < max_iterations; i++, a++) {
        long long b2 = a * a - n;
        long long b = (long long)sqrt((double)b2);

        /* If b2 is a square, n = (a-b)(a+b). */
        if (b * b == b2)
            return a - b;
    }

    return 0;
}

int main(void)
{
    long long n = 8051;

    long long factor = fermat(n, 1000);

    if (factor != 0)
        printf("Factor: %lld\n", factor);
    else
        printf("No factor found\n");

    return 0;
}
