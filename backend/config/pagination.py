from rest_framework.pagination import PageNumberPagination


class StandardPagination(PageNumberPagination):
    """{count, next, previous, results}. Clients may ask for ?page_size=200 (max 500)."""

    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 500
